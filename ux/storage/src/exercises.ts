import { pickExercise, type ContentDocument, type Exercise, type SavedConnection, type SavedReview } from '@memorylab/core';

import { connections } from './connections';
import { getDocument, reviews } from './content';
import type { Database } from './database';

/** A card asking through a connection comes with the connection and the note at its other end, its cue. */
export type ExerciseCard =
  | { note: ContentDocument; exercise: Exclude<Exercise, { kind: 'relate' }> }
  | { note: ContentDocument; exercise: Extract<Exercise, { kind: 'relate' }>; connection: SavedConnection; neighbour: ContentDocument };

function grouped<T>(items: Iterable<T>, keys: (item: T) => string[], wanted: ReadonlySet<string>) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    for (const key of keys(item)) {
      if (!wanted.has(key)) continue;
      const group = groups.get(key);
      if (group) group.push(item);
      else groups.set(key, [item]);
    }
  }
  return groups;
}

/** Each note as stored, in the given order, with the exercise its card asks today; a note not stored is left out. */
export function cardExercises(db: Database, userId: string, noteIds: string[]): ExerciseCard[] {
  const wanted = new Set(noteIds);
  const reviewsOf = grouped(reviews(db, userId), (review: SavedReview) => [review.noteId], wanted);
  const connectionsOf = grouped(connections(db, userId), (c: SavedConnection) => [c.fromNoteId, c.toNoteId], wanted);
  const notes = new Map<string, ContentDocument | undefined>();
  const noteById = (id: string) => {
    if (!notes.has(id)) notes.set(id, getDocument(db, userId, id));
    return notes.get(id);
  };
  const cards: ExerciseCard[] = [];
  for (const id of noteIds) {
    const note = noteById(id);
    if (!note) continue;
    const own = connectionsOf.get(id) ?? [];
    const exercise = pickExercise(note, reviewsOf.get(id) ?? [], own, noteById);
    if (exercise.kind !== 'relate') {
      cards.push({ note, exercise });
      continue;
    }
    const connection = own.find((c) => c.id === exercise.connectionId)!;
    const neighbour = noteById(connection.fromNoteId === id ? connection.toNoteId : connection.fromNoteId)!;
    cards.push({ note, exercise, connection, neighbour });
  }
  return cards;
}
