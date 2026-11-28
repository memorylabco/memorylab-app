import { getDocument, updateDocument, type Database } from '@memorylab/storage';

import { clozeAnswers } from '../notes/details/fields';

/** The card fields the revision panel edits. */
export type CardFields = { front: string; back: string } | { text: string };

/**
 * Writes a card's shown fields into the card as stored, so the fields the panel doesn't show, such as a flashcard's
 * hint, keep what another tab saved meanwhile. A deleted note stays deleted, and the edits go with it.
 */
export function saveCardFields(db: Database, userId: string, id: string, fields: CardFields): void {
  const note = getDocument(db, userId, id);
  if (!note) return;
  updateDocument(
    db,
    userId,
    id,
    'text' in fields
      ? { cloze: { ...note.cloze, text: fields.text, answers: clozeAnswers(fields.text) } }
      : { flashcard: { ...note.flashcard, ...fields } },
  );
}
