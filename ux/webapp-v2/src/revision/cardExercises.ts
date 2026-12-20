import { pickExercise, type ContentDocument, type SavedReview } from '@memorylab/core';
import { getDocument, reviews, type Database } from '@memorylab/storage';

import type { Exercise } from './revision';

export type ExerciseCard = { note: ContentDocument; exercise: Exercise };

/**
 * Each note as stored, in the given order, with the exercise its card asks today; a note not stored is left out.
 * Revision asks nothing through a connection yet, so a note is asked as if it had none.
 */
export function cardExercises(db: Database, userId: string, noteIds: string[]): ExerciseCard[] {
  const wanted = new Set(noteIds);
  const reviewsOf = new Map<string, SavedReview[]>();
  for (const review of reviews(db, userId)) {
    if (!wanted.has(review.noteId)) continue;
    const own = reviewsOf.get(review.noteId);
    if (own) own.push(review);
    else reviewsOf.set(review.noteId, [review]);
  }
  const cards: ExerciseCard[] = [];
  for (const id of noteIds) {
    const note = getDocument(db, userId, id);
    if (!note) continue;
    const { kind } = pickExercise(note, reviewsOf.get(id) ?? [], [], () => undefined);
    cards.push({ note, exercise: kind as Exercise });
  }
  return cards;
}
