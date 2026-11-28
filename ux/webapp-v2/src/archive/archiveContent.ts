import type { ContentDocument } from '@memorylab/core';
import { noteCounts, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { and, eq } from 'drizzle-orm';

export type ArchivedDeck = { id: string; title: unknown; color: unknown; notes: number; archivedAt: unknown };

export type ArchivedPage = {
  id: string;
  title: unknown;
  /** The page it is in, when that page isn't archived itself. */
  parentTitle: unknown;
  /** The archived pages beneath it, at any depth, which restore with it. */
  subPages: number;
  archivedAt: unknown;
};

export type NoteDeck = { title: unknown; color: unknown; archived: boolean };

export type ArchivedNote = { id: string; title: unknown; deck: NoteDeck | null; archivedAt: unknown };

export type ArchiveContent = { decks: ArchivedDeck[]; pages: ArchivedPage[]; notes: ArchivedNote[] };

function stored(db: Database, userId: string, contentType: string) {
  return db
    .select({ document: content.document, archived: content.archived })
    .from(content)
    .where(and(eq(content.userId, userId), eq(content.deleted, false), eq(content.contentType, contentType)))
    .all();
}

// No write records when something was archived, so its last write, the archive itself unless it was edited since, stands in.
const archivedAt = (doc: ContentDocument) => doc.updatedAt;

const latestFirst = <T extends { id: string; archivedAt: unknown }>(items: T[]) => {
  const time = (item: T) => (typeof item.archivedAt === 'number' ? item.archivedAt : 0);
  return items.sort((a, b) => time(b) - time(a) || a.id.localeCompare(b.id));
};

function archivedPages(db: Database, userId: string): ArchivedPage[] {
  const pages = new Map(stored(db, userId, 'page').map((row) => [row.document.id, row]));
  const parentOf = (id: string) => {
    const parentId = pages.get(id)?.document.parentId;
    return typeof parentId === 'string' ? pages.get(parentId) : undefined;
  };
  const children = new Map<string, string[]>();
  for (const id of pages.keys()) {
    const parent = parentOf(id);
    if (parent) children.set(parent.document.id, [...(children.get(parent.document.id) ?? []), id]);
  }
  // From the parent up, ending where the parents loop back.
  const above = (id: string) => {
    const chain: string[] = [];
    for (let parent = parentOf(id); parent && parent.document.id !== id && !chain.includes(parent.document.id); ) {
      chain.push(parent.document.id);
      parent = parentOf(parent.document.id);
    }
    return chain;
  };
  // Restoring a page restores every archived page beneath it, under open pages too.
  const restoredWith = (id: string) => {
    const seen = new Set([id]);
    for (let level = [id]; level.length > 0; ) {
      level = level.flatMap((page) => children.get(page) ?? []).filter((child) => !seen.has(child));
      for (const page of level) seen.add(page);
    }
    seen.delete(id);
    return [...seen].filter((page) => pages.get(page)!.archived);
  };

  const reached = new Set<string>();
  const listing = (id: string): ArchivedPage => {
    const restored = restoredWith(id);
    for (const page of [id, ...restored]) reached.add(page);
    const doc = pages.get(id)!.document;
    const parent = parentOf(id);
    return {
      id,
      title: doc.title,
      parentTitle: parent && !parent.archived ? parent.document.title : null,
      subPages: restored.length,
      archivedAt: archivedAt(doc),
    };
  };
  const archived = [...pages.keys()].filter((id) => pages.get(id)!.archived);
  const listed = archived.filter((id) => !above(id).some((page) => pages.get(page)!.archived)).map(listing);
  // What is left is beneath a loop of parents with an archived page in it, which has no top, so that page stands for it.
  for (const id of archived) {
    if (reached.has(id)) continue;
    const chain = [id, ...above(id)];
    const looped = parentOf(chain.at(-1)!)?.document.id;
    const loop = looped === undefined ? chain : chain.slice(chain.indexOf(looped));
    listed.push(listing(loop.find((page) => pages.get(page)!.archived) ?? id));
  }
  return latestFirst(listed);
}

/**
 * Every archived deck, page and note. A note in an archived deck is counted under its deck; a note archived itself is
 * listed under Notes, whatever its deck, and restores on its own.
 */
export function archiveContent(db: Database, userId: string): ArchiveContent {
  const deckRows = stored(db, userId, 'deck');
  const archivedDecks = deckRows.filter((row) => row.archived).map((row) => row.document);
  const counts = noteCounts(
    db,
    userId,
    archivedDecks.map((deck) => deck.id),
  );
  const decksById = new Map(deckRows.map((row) => [row.document.id, row]));
  const deckOf = (note: ContentDocument): NoteDeck | null => {
    const row = typeof note.topicId === 'string' ? decksById.get(note.topicId) : undefined;
    return row ? { title: row.document.title, color: row.document.customization?.color, archived: row.archived } : null;
  };
  return {
    decks: latestFirst(
      archivedDecks.map((deck) => ({
        id: deck.id,
        title: deck.title,
        color: deck.customization?.color,
        notes: counts.get(deck.id) ?? 0,
        archivedAt: archivedAt(deck),
      })),
    ),
    pages: archivedPages(db, userId),
    notes: latestFirst(
      stored(db, userId, 'note')
        .filter((row) => row.archived)
        .map(({ document: note }) => ({ id: note.id, title: note.title, deck: deckOf(note), archivedAt: archivedAt(note) })),
    ),
  };
}
