import { createNote, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { and, eq, sql } from 'drizzle-orm';

export type ExtractedNote = { id: string; title: string; content: string };

/**
 * Saves the notes drafted from a page in one transaction, each pointing back to the page by `referenceId`, as v1 does.
 * A draft already saved under its id is left as it is.
 */
export function saveExtractedNotes(db: Database, userId: string, pageId: string, notes: ExtractedNote[]): void {
  db.transaction((tx) => {
    for (const note of notes) {
      const stored = tx
        .select({ id: content.id })
        .from(content)
        .where(and(eq(content.userId, userId), eq(content.id, note.id)))
        .get();
      if (!stored)
        createNote(tx, userId, note.id, {
          title: note.title,
          content: note.content,
          tags: [],
          topicId: null,
          referenceId: pageId,
        });
    }
  });
}

export type SavedFromPage = { id: string; title: unknown; topicId: unknown; flashcard: unknown; cloze: unknown };

const field = (name: string) => sql<unknown>`json_extract(${content.document}, ${`$.${name}`})`;

/** The notes saved from a page that aren't archived. */
export function notesFromPage(db: Database, userId: string, pageId: string): SavedFromPage[] {
  return db
    .select({
      id: content.id,
      title: field('title'),
      topicId: content.topicId,
      flashcard: field('flashcard'),
      cloze: field('cloze'),
    })
    .from(content)
    .where(
      and(
        eq(content.userId, userId),
        eq(content.contentType, 'note'),
        eq(content.deleted, false),
        eq(content.archived, false),
        sql`json_extract(${content.document}, '$.referenceId') = ${pageId}`,
      ),
    )
    .all();
}
