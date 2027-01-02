import {
  clozeOf,
  draftFields,
  flashcardOf,
  rewriteFields,
  suitsDraft,
  untouchedDraft,
  type Card,
  type ContentDocument,
  type NoteText,
} from '@memorylab/core';

import { addToNote, getDocument, updateDocument } from './content';
import type { Database } from './database';

function noteWith(db: Database, userId: string, id: string): ContentDocument | undefined {
  const doc = getDocument(db, userId, id);
  return doc?.contentType === 'note' ? doc : undefined;
}

/**
 * Keeps the card the AI drafted for the text `asked`, or none, in place of any earlier draft. A note deleted, archived
 * or rewritten since is left alone, and so is one with a card of the person's or a draft they removed. It isn't the
 * person's edit, so any they made on another device meanwhile wins over it.
 */
export function keepDraft(db: Database, userId: string, id: string, asked: NoteText, card: Card | null): boolean {
  const note = noteWith(db, userId, id);
  if (!note || !suitsDraft(note, asked)) return false;
  if (JSON.stringify(note.draftedCard ?? null) === JSON.stringify(card)) return false;
  addToNote(db, userId, id, draftFields(note, card));
  return true;
}

/** Puts another draft the person asked for in place of an untouched one, and returns whether it did. */
export function rewriteDraft(db: Database, userId: string, id: string, card: Card): boolean {
  const note = noteWith(db, userId, id);
  const kind = note && untouchedDraft(note);
  if (!kind) return false;
  const replacesOwn = card.cloze ? kind !== 'cloze' && clozeOf(note) : kind !== 'flashcard' && flashcardOf(note);
  if (replacesOwn) return false;
  updateDocument(db, userId, id, rewriteFields(note, card));
  return true;
}
