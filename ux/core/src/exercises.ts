import type { Connection } from './connections';
import type { ContentDocument } from './contentDocument';
import type { SavedReview } from './reviewLog';

export type ExerciseKind = 'recall' | 'explain' | 'flashcard' | 'cloze' | 'relate';

/** Relate asks for a note through one of its connections; the other kinds ask for the note on its own. */
export type Exercise = { kind: Exclude<ExerciseKind, 'relate'> } | { kind: 'relate'; connectionId: string };

type Note = Pick<ContentDocument, 'id' | 'flashcard' | 'cloze'>;
type StoredConnection = Connection & Partial<Pick<ContentDocument, '_deleted'>>;

const byTime = (a: SavedReview, b: SavedReview) =>
  a.date.localeCompare(b.date) || a.reviewedAt.localeCompare(b.reviewedAt);

/** The kinds that ask for the note on its own, in the order a note never asked is asked them. */
function singleNoteExercises(note: Note): Exercise[] {
  const exercises: Exercise[] = [];
  if (note.flashcard?.front || note.flashcard?.back) exercises.push({ kind: 'flashcard' });
  if (note.cloze?.text) exercises.push({ kind: 'cloze' });
  exercises.push({ kind: 'recall' }, { kind: 'explain' });
  return exercises;
}

function connectionExercises(note: Note, connections: Iterable<StoredConnection>): Exercise[] {
  return [...connections]
    .filter((c) => c.state === 'applied' && !c._deleted && (c.fromNoteId === note.id || c.toNoteId === note.id))
    .map((c) => c.id)
    .sort()
    .map((connectionId) => ({ kind: 'relate', connectionId }));
}

/** Once a note's last two ratings were Easy, only its connections are asked, until a rating that isn't. */
function candidates(single: Exercise[], connected: Exercise[], knownWell: boolean): Exercise[] {
  return knownWell && connected.length > 0 ? connected : single;
}

// A connection's id never matches a kind's name.
const askedAs = (exercise: Exercise) => ('connectionId' in exercise ? exercise.connectionId : exercise.kind);

/**
 * The exercise a due note gets today, from its reviews and its connections. Either may hold other notes'; only the
 * note's own count. Ties go the same way on every device.
 */
export function pickExercise(
  note: Note,
  reviews: Iterable<SavedReview>,
  connections: Iterable<StoredConnection>,
  _noteById: (id: string) => Pick<ContentDocument, '_deleted' | 'isArchived'> | undefined,
): Exercise {
  const own = [...reviews].filter((review) => review.noteId === note.id && !review._deleted).sort(byTime);
  const knownWell = own.length >= 2 && own.slice(-2).every((review) => review.rating === 'Easy');
  const asked = new Map<string, number>();
  own.forEach((review, index) => {
    const exercise = review.connectionId ?? review.exercise;
    if (exercise) asked.set(exercise, index);
  });
  const lastAsked = (exercise: Exercise) => asked.get(askedAs(exercise)) ?? -1;
  return candidates(singleNoteExercises(note), connectionExercises(note, connections), knownWell).reduce((least, exercise) =>
    lastAsked(exercise) < lastAsked(least) ? exercise : least,
  );
}
