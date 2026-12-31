import { tagsOf, withTag, type ContentDocument } from '@memorylab/core';
import { and, eq, inArray } from 'drizzle-orm';

import { updateDocument } from './content';
import type { Database } from './database';
import { content } from './schema';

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
 * Changes every stored note among `ids`, or none: `change` gives a note's changes, or nothing to leave it. A note
 * archived or deleted since it was picked is left alone. It returns the ids it changed, as each write below does.
 */
function changeNotes(
  db: Database,
  userId: string,
  ids: string[],
  change: (note: ContentDocument) => Partial<ContentDocument> | undefined,
  archived = false,
): string[] {
  return db.transaction((tx) =>
    storedNotes(tx, userId, ids, archived).flatMap((note) => {
      const changes = change(note);
      if (!changes) return [];
      updateDocument(tx, userId, note.id, changes);
      return [note.id];
    }),
  );
}

/** Adds the tag to each note that doesn't have it in any case. */
export const tagNotes = (db: Database, userId: string, ids: string[], tag: string) =>
  changeNotes(db, userId, ids, (note) => {
    const tags = tagsOf(note);
    const next = withTag(tags, tag);
    return next === tags ? undefined : { tags: next };
  });

export const moveNotes = (db: Database, userId: string, ids: string[], deckId: string | null) =>
  changeNotes(db, userId, ids, (note) => ((note.topicId ?? null) === deckId ? undefined : { topicId: deckId }));

export const archiveNotes = (db: Database, userId: string, ids: string[]) =>
  changeNotes(db, userId, ids, () => ({ isArchived: true }));

export const unarchiveNotes = (db: Database, userId: string, ids: string[]) =>
  changeNotes(db, userId, ids, () => ({ isArchived: false }), true);

// Deleted as every other write deletes, so sync tells the other devices.
export const deleteNotes = (db: Database, userId: string, ids: string[]) =>
  changeNotes(db, userId, ids, () => ({ _deleted: true }));
