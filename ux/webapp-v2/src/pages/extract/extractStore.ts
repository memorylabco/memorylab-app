import { createNote, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { and, eq } from 'drizzle-orm';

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
