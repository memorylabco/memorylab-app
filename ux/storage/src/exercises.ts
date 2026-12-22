import type { ContentDocument, Exercise, SavedConnection } from '@memorylab/core';

import type { Database } from './database';

export type ExerciseCard =
  | { note: ContentDocument; exercise: Exclude<Exercise, { kind: 'relate' }> }
  | { note: ContentDocument; exercise: Extract<Exercise, { kind: 'relate' }>; connection: SavedConnection; neighbour: ContentDocument };

export function cardExercises(_db: Database, _userId: string, _noteIds: string[]): ExerciseCard[] {
  return [];
}
