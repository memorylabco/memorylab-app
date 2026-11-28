import { createNote, getDocument, updateDocument, type Database } from '@memorylab/storage';

import { flashcardOf, storedCard } from '../notes/details/fields';
import type { MaterialKind } from './types';

export type GapCard = { sourceId: string; sourceKind: MaterialKind; front: string; back: string };

/**
 * Puts a gap's flashcard on the note its question came from, unless that note has one by now. A question from a
 * page, or from text selected outside a note, has no note, so the card comes as a new note saved from the page.
 * Returns the note the card is on, or why it was not added.
 */
export function addQuizCard(
  db: Database,
  userId: string,
  gap: GapCard,
): { noteId: string; title: string } | 'has-card' | 'no-note' {
  const card = { front: gap.front.trim() || gap.back.trim(), back: gap.back.trim(), hint: '' };
  if (gap.sourceKind === 'note') {
    const note = getDocument(db, userId, gap.sourceId);
    if (note?.contentType !== 'note') return 'no-note';
    if (flashcardOf(note)) return 'has-card';
    updateDocument(db, userId, note.id, storedCard(note, 'flashcard', card));
    return { noteId: note.id, title: typeof note.title === 'string' ? note.title : '' };
  }
  const page = gap.sourceKind === 'page' ? getDocument(db, userId, gap.sourceId) : undefined;
  const id = crypto.randomUUID();
  createNote(db, userId, id, {
    title: card.front,
    content: card.back,
    flashcard: card,
    tags: [],
    topicId: null,
    isArchived: false,
    ...(page?.contentType === 'page' ? { referenceId: page.id } : {}),
  });
  return { noteId: id, title: card.front };
}
