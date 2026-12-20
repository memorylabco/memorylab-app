import type { Connection } from './connections';
import type { ContentDocument } from './contentDocument';
import type { SavedReview } from './reviewLog';

export type ExerciseKind = 'recall' | 'explain' | 'flashcard' | 'cloze' | 'relate';

/** Relate asks for a note through one of its connections; the other kinds ask for the note on its own. */
export type Exercise = { kind: Exclude<ExerciseKind, 'relate'> } | { kind: 'relate'; connectionId: string };

export function pickExercise(
  _note: Pick<ContentDocument, 'id' | 'flashcard' | 'cloze'>,
  _reviews: Iterable<SavedReview>,
  _connections: Iterable<Connection & Partial<Pick<ContentDocument, '_deleted'>>>,
): Exercise {
  return { kind: 'recall' };
}
