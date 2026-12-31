import { createDocument, deleteDocument, updateDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { and, eq, sql } from 'drizzle-orm';

import { sameText, type NoteText, type NoteTextSaved } from '../notes/noteText';
import { pageContentText } from '@memorylab/core';

export type PageSaveOptions = { bases: NoteText[]; mayCreate: boolean; parentId: string | null };

const text = (value: unknown) => (typeof value === 'string' ? value : '');

/**
 * Saves a page's title and content as `saveNoteText` saves a note's, only over a text the editor knew. The content
 * arrives as the JSON text of TipTap's document and is stored as the document itself, as v1 stores it.
 * A new page is created under `parentId`.
 */
export function savePageText(
  db: Database,
  userId: string,
  id: string,
  next: NoteText,
  { bases, mayCreate, parentId }: PageSaveOptions,
): NoteTextSaved {
  const row = db
    .select({ deleted: content.deleted, document: content.document })
    .from(content)
    .where(and(eq(content.userId, userId), eq(content.id, id)))
    .get();
  const fields = { title: next.title, content: next.content === '' ? null : (JSON.parse(next.content) as unknown) };
  if (!row) {
    if (!mayCreate) return { kind: 'deleted' };
    createDocument(db, { ...fields, id, userId, contentType: 'page', parentId });
    return { kind: 'saved' };
  }
  if (row.deleted) return { kind: 'deleted' };
  const stored = { title: text(row.document.title), content: pageContentText(row.document.content) };
  if (sameText(stored, next)) return { kind: 'saved' };
  if (!bases.some((base) => sameText(base, stored))) return { kind: 'conflict', stored };
  updateDocument(db, userId, id, fields);
  return { kind: 'saved' };
}

type PageRow = { id: string; parentId: unknown; archived: boolean };

// Archived pages too, since a page beneath an archived one is still beneath it.
function pageRows(db: Database, userId: string): PageRow[] {
  return db
    .select({ id: content.id, parentId: sql<unknown>`json_extract(${content.document}, '$.parentId')`, archived: content.archived })
    .from(content)
    .where(and(eq(content.userId, userId), eq(content.contentType, 'page'), eq(content.deleted, false)))
    .all();
}

// Pages whose parents form a loop are each beneath the other, so each is visited once.
function beneath(rows: PageRow[], id: string): PageRow[] {
  const found: PageRow[] = [];
  const seen = new Set([id]);
  for (let parents = [id]; parents.length > 0; ) {
    const children = rows.filter((row) => typeof row.parentId === 'string' && parents.includes(row.parentId) && !seen.has(row.id));
    for (const child of children) seen.add(child.id);
    found.push(...children);
    parents = children.map((child) => child.id);
  }
  return found;
}

function family(db: Database, userId: string, id: string) {
  const rows = pageRows(db, userId);
  const page = rows.find((row) => row.id === id);
  if (!page) throw new Error(`No page ${id} for this user`);
  return [page, ...beneath(rows, id)];
}

/** Puts a page under another, or at the top level with null. A page can't go under itself or a page beneath it. */
export function movePage(db: Database, userId: string, id: string, parentId: string | null): void {
  const rows = pageRows(db, userId);
  if (!rows.some((row) => row.id === id)) throw new Error(`No page ${id} for this user`);
  if (parentId !== null) {
    if (!rows.some((row) => row.id === parentId)) throw new Error(`No page ${parentId} for this user`);
    if (parentId === id || beneath(rows, id).some((row) => row.id === parentId)) {
      throw new Error('A page can’t move inside itself or its own sub-pages');
    }
  }
  updateDocument(db, userId, id, { parentId });
}

/** Archives a page and every page beneath it, at any depth, in one transaction, and returns those it archived. */
export function archivePage(db: Database, userId: string, id: string): string[] {
  return db.transaction((tx) => {
    const archived = family(tx, userId, id).filter((row) => !row.archived);
    for (const row of archived) updateDocument(tx, userId, row.id, { isArchived: true });
    return archived.map((row) => row.id);
  });
}

/** Restores the archived pages among `ids`, such as those one archive took, and no page beneath them. */
export function restorePages(db: Database, userId: string, ids: string[]): void {
  const archived = new Set(pageRows(db, userId).filter((row) => row.archived).map((row) => row.id));
  db.transaction((tx) => {
    for (const id of ids) if (archived.has(id)) updateDocument(tx, userId, id, { isArchived: false });
  });
}

/**
 * Restores a page and every page beneath it. A page whose parent stays archived shows at the top level, and goes back
 * under its parent once that is restored, as each keeps its parent.
 */
export function unarchivePage(db: Database, userId: string, id: string): void {
  db.transaction((tx) => {
    for (const row of family(tx, userId, id)) if (row.archived) updateDocument(tx, userId, row.id, { isArchived: false });
  });
}

/** Deletes a page and every page beneath it, at any depth, in one transaction. Notes saved from them stay. */
export function deletePage(db: Database, userId: string, id: string): void {
  db.transaction((tx) => {
    for (const row of family(tx, userId, id)) deleteDocument(tx, userId, row.id);
  });
}

export type PageListing = { id: string; title: unknown; parentId: unknown; updatedAt: unknown };

/** The pages that aren't archived, without their content, and the ids of every page beneath this one, archived or not. */
export function pageFamily(db: Database, userId: string, id: string): { pages: PageListing[]; below: string[] } {
  const pages = db
    .select({
      id: content.id,
      title: sql<unknown>`json_extract(${content.document}, '$.title')`,
      parentId: sql<unknown>`json_extract(${content.document}, '$.parentId')`,
      updatedAt: sql<unknown>`json_extract(${content.document}, '$.updatedAt')`,
    })
    .from(content)
    .where(and(eq(content.userId, userId), eq(content.contentType, 'page'), eq(content.deleted, false), eq(content.archived, false)))
    .all();
  return { pages, below: beneath(pageRows(db, userId), id).map((row) => row.id) };
}
