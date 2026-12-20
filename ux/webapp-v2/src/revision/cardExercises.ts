import { pickExercise } from '@memorylab/core';
import { getDocument, noteConnections, reviews, type Database } from '@memorylab/storage';

import type { Exercise } from './revision';

/**
 * The exercise each note's card asks today, by the note's id. Revision asks nothing through a connection yet, so a
 * note due one is asked the way it would be if it had no connections.
 */
export function cardExercises(db: Database, userId: string, noteIds: string[]): Record<string, Exercise> {
  const asked = reviews(db, userId);
  const noteById = (id: string) => getDocument(db, userId, id);
  const exercises: Record<string, Exercise> = {};
  for (const id of noteIds) {
    const note = noteById(id);
    if (!note) continue;
    const picked = pickExercise(note, asked, noteConnections(db, userId, id), noteById);
    exercises[id] = picked.kind === 'relate' ? (pickExercise(note, asked, [], noteById).kind as Exercise) : picked.kind;
  }
  return exercises;
}
