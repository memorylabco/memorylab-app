import { searchTerms, type ContentDocument } from '@memorylab/core';
import { columnsHoldWords, updateDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';

import { tagsOf, withTag } from '../notes/details/fields';

export type NoteRow = {
  id: string;
  title: unknown;
  /** The start of the note's markdown, long enough for one line. */
  opening: unknown;
  deckId: string | null;
  flashcard: boolean;
  cloze: boolean;
  createdAt: unknown;
  nextReviewDate: string | null;
  tags: string[];
};

export type DeckRow = { id: string; title: unknown; color: unknown; archived: boolean };

export type NotesList = { notes: NoteRow[]; decks: DeckRow[] };

export const openingLength = 240;

const field = (path: string) => sql`json_extract(${content.document}, ${path})`;
const filled = (path: string) => sql<number>`coalesce(${field(path)}, '') <> ''`;

const isListed = (userId: string) => [
  eq(content.userId, userId),
  eq(content.deleted, false),
  eq(content.contentType, 'note'),
  eq(content.archived, false),
];

// SQLite gives an array as its JSON.
function parsedTags(json: string | null): string[] {
  const tags: unknown[] = json === null ? [] : JSON.parse(json);
  return tags.filter((tag) => typeof tag === 'string');
}

/** Every note allNotes lists, newest first, without its body, and every deck a note can name. */
export function notesList(db: Database, userId: string): NotesList {
  const notes = db
    .select({
      id: content.id,
      title: sql<unknown>`${field('$.title')}`,
      opening: sql<unknown>`substr(${field('$.content')}, 1, ${openingLength})`,
      deckId: content.topicId,
      flashcard: sql<number>`${filled('$.flashcard.front')} or ${filled('$.flashcard.back')}`,
      cloze: filled('$.cloze.text'),
      createdAt: sql<unknown>`${field('$.createdAt')}`,
      nextReviewDate: content.nextReviewDate,
      tags: sql<string | null>`case when json_type(${content.document}, '$.tags') = 'array' then ${field('$.tags')} end`,
    })
    .from(content)
    .where(and(...isListed(userId)))
    .orderBy(desc(field('$.createdAt')), content.id)
    .all()
    .map((row) => ({ ...row, flashcard: Boolean(row.flashcard), cloze: Boolean(row.cloze), tags: parsedTags(row.tags) }));
  const decks = db
    .select({
      id: content.id,
      title: sql<unknown>`${field('$.title')}`,
      color: sql<unknown>`${field('$.customization.color')}`,
      archived: content.archived,
    })
    .from(content)
    .where(and(eq(content.userId, userId), eq(content.deleted, false), eq(content.contentType, 'deck')))
    .all();
  return { notes, decks };
}

export type Matching = { query: string; ids: string[] };

/**
 * The ids of the listed notes whose title, markdown and tags hold every word of the query, as the web's search matches,
 * with the query they answer, as a screen can still hold an earlier query's answer.
 */
export function noteIdsMatching(db: Database, userId: string, query: string): Matching {
  const terms = searchTerms(query);
  if (!terms.phrase) return { query, ids: [] };
  const ids = db
    .select({ id: content.id })
    .from(content)
    .where(and(...isListed(userId), columnsHoldWords([content.titleLower, content.contentLower, content.tagsLower], terms)))
    .all()
    .map((row) => row.id);
  return { query, ids };
}

// SQLite allows only so many variables in one statement.
const idsPerRead = 500;

function storedNotes(db: Database, userId: string, ids: string[], archived: boolean): ContentDocument[] {
  const found: ContentDocument[] = [];
  for (let start = 0; start < ids.length; start += idsPerRead) {
    const rows = db
      .select({ document: content.document })
      .from(content)
      .where(
        and(
          eq(content.userId, userId),
          eq(content.deleted, false),
          eq(content.contentType, 'note'),
          eq(content.archived, archived),
          inArray(content.id, ids.slice(start, start + idsPerRead)),
        ),
      )
      .all();
    found.push(...rows.map((row) => row.document));
  }
  return found;
}

/**
 * Each of these writes changes every note it names in its one call, so the storage worker's transaction applies it to
 * all of them or none. A note archived or deleted since it was picked is left alone. Each returns the ids it changed.
 */
export function tagNotes(db: Database, userId: string, ids: string[], tag: string): string[] {
  return storedNotes(db, userId, ids, false).flatMap((note) => {
    const tags = tagsOf(note);
    const next = withTag(tags, tag);
    if (next === tags) return [];
    updateDocument(db, userId, note.id, { tags: next });
    return [note.id];
  });
}

export function moveNotes(db: Database, userId: string, ids: string[], deckId: string | null): string[] {
  return storedNotes(db, userId, ids, false).flatMap((note) => {
    if ((note.topicId ?? null) === deckId) return [];
    updateDocument(db, userId, note.id, { topicId: deckId });
    return [note.id];
  });
}

export function archiveNotes(db: Database, userId: string, ids: string[]): string[] {
  return storedNotes(db, userId, ids, false).map((note) => updateDocument(db, userId, note.id, { isArchived: true }).id);
}

export function unarchiveNotes(db: Database, userId: string, ids: string[]): string[] {
  return storedNotes(db, userId, ids, true).map((note) => updateDocument(db, userId, note.id, { isArchived: false }).id);
}

// Deleted as every other write deletes, so sync tells the other devices.
export function deleteNotes(db: Database, userId: string, ids: string[]): string[] {
  return storedNotes(db, userId, ids, false).map((note) => updateDocument(db, userId, note.id, { _deleted: true }).id);
}
