import { createNote, getDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { and, eq } from 'drizzle-orm';

export type ExtractedNote = { id: string; title: string; content: string; deckId?: string | null };

/**
 * Saves the notes drafted from a page in one transaction, each pointing back to the page by `referenceId`, as v1 does.
 * A draft already saved under its id is left as it is, and one whose deck was archived or deleted is saved in none.
 * Returns true, as a build that saved each in no deck returned nothing.
 */
export function saveExtractedNotes(db: Database, userId: string, pageId: string, notes: ExtractedNote[]): true {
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
          topicId: deckToSaveIn(tx, userId, note.deckId),
          referenceId: pageId,
          captureMethod: 'ownPage',
        });
    }
  });
  return true;
}

function deckToSaveIn(db: Database, userId: string, deckId: string | null | undefined) {
  const deck = deckId ? getDocument(db, userId, deckId) : undefined;
  return deck?.contentType === 'deck' && deck.isArchived !== true ? deck.id : null;
}
