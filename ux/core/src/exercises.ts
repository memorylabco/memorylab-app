import type { Connection } from './connections';
import type { SavedReview } from './reviewLog';

export type ExerciseKind = 'recall' | 'explain' | 'flashcard' | 'cloze' | 'relate';

/** Relate asks for a note through one of its connections; the other kinds ask for the note on its own. */
export type Exercise = { kind: Exclude<ExerciseKind, 'relate'> } | { kind: 'relate'; connectionId: string };

type Note = { id: string; flashcard?: { front?: unknown; back?: unknown } | null; cloze?: { text?: unknown } | null };
type StoredConnection = Connection & { _deleted?: boolean };
type NoteById = (id: string) => { _deleted?: boolean; isArchived?: unknown } | undefined;

// A review's date is the local one, which differs between time zones; its time is in UTC.
const byTime = (a: SavedReview, b: SavedReview) => a.reviewedAt.localeCompare(b.reviewedAt);

/** The kinds that ask for the note on its own, in the order a note never asked is asked them. */
function singleNoteExercises(note: Note): Exercise[] {
  const exercises: Exercise[] = [];
  if (note.flashcard?.front || note.flashcard?.back) exercises.push({ kind: 'flashcard' });
  if (note.cloze?.text) exercises.push({ kind: 'cloze' });
  exercises.push({ kind: 'recall' }, { kind: 'explain' });
  return exercises;
}

const shown = (neighbour: ReturnType<NoteById>) => !!neighbour && !neighbour._deleted && neighbour.isArchived !== true;

function connectionExercises(note: Note, connections: Iterable<StoredConnection>, noteById: NoteById): Exercise[] {
  return [...connections]
    .filter((c) => c.state === 'applied' && !c._deleted && (c.fromNoteId === note.id || c.toNoteId === note.id))
    .filter((c) => shown(noteById(c.fromNoteId === note.id ? c.toNoteId : c.fromNoteId)))
    .map((c) => c.id)
    .sort()
    .map((connectionId) => ({ kind: 'relate', connectionId }));
}

/** Once a note's last two ratings were Easy, only its connections are asked, until a rating that isn't. */
function candidates(single: Exercise[], connected: () => Exercise[], knownWell: boolean): Exercise[] {
  if (!knownWell) return single;
  const exercises = connected();
  return exercises.length > 0 ? exercises : single;
}

// A connection's id never matches a kind's name.
const askedAs = (exercise: Exercise) => ('connectionId' in exercise ? exercise.connectionId : exercise.kind);

/**
 * The exercise a due note gets today, from its reviews and its connections. Either may hold other notes'; only the
 * note's own count. `noteById` finds a connection's other note, which is passed over if missing, deleted or archived.
 * Ties go the same way on every device.
 */
export function pickExercise(
  note: Note,
  reviews: Iterable<SavedReview>,
  connections: Iterable<StoredConnection>,
  noteById: NoteById,
): Exercise {
  const own = [...reviews].filter((review) => review.noteId === note.id && !review._deleted).sort(byTime);
  const knownWell = own.length >= 2 && own.slice(-2).every((review) => review.rating === 'Easy');
  const asked = new Map<string, number>();
  own.forEach((review, index) => {
    const exercise = review.connectionId ?? review.exercise;
    if (exercise) asked.set(exercise, index);
  });
  const lastAsked = (exercise: Exercise) => asked.get(askedAs(exercise)) ?? -1;
  return candidates(singleNoteExercises(note), () => connectionExercises(note, connections, noteById), knownWell).reduce((least, exercise) =>
    lastAsked(exercise) < lastAsked(least) ? exercise : least,
  );
}
