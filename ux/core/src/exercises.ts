export type ExerciseKind = 'recall' | 'explain' | 'flashcard' | 'cloze' | 'relate';

/** Relate asks for a note through one of its connections; the other kinds ask for the note on its own. */
export type Exercise = { kind: Exclude<ExerciseKind, 'relate'> } | { kind: 'relate'; connectionId: string };
