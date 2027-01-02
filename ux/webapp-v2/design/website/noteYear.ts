import { pickExercise, rateNote, ratingGaps, relateQuestion, schedulingSettings, type Exercise, type SavedConnection, type SavedReview } from '@memorylab/core';
import { connections, notes } from './library';

const day = 86_400_000;

export type Visit = { day: number; kind: Exercise['kind']; question: string };

const savedConnections = connections.map((each) => ({
  id: `${each.from}-${each.to}`,
  userId: 'demo',
  contentType: 'connection',
  fromNoteId: each.from,
  toNoteId: each.to,
  relation: each.relation,
  reason: each.reason,
  fromQuestion: each.fromQuestion,
  toQuestion: each.toQuestion,
  madeBy: each.by,
  state: each.state ?? 'applied',
})) as unknown as SavedConnection[];

const noteById = (id: string) => notes.find((note) => note.id === id);

/** Every time the apps ask for a note in its first year, rated Easy each time, by their own scheduler and rules. */
export function noteYear(noteId: string): Visit[] {
  const note = noteById(noteId)!;
  const settings = schedulingSettings();
  const start = Date.UTC(2027, 0, 1, 12);
  const visits: Visit[] = [];
  const reviews: SavedReview[] = [];
  let data: ReturnType<typeof rateNote> | undefined;
  for (let at = 1; at <= 365; ) {
    const now = new Date(start + at * day);
    const exercise = pickExercise(note, reviews, savedConnections, (id) => ({ isArchived: noteById(id)?.archived }));
    const connection = 'connectionId' in exercise ? savedConnections.find((each) => each.id === exercise.connectionId) : undefined;
    const neighbour = connection && noteById(connection.fromNoteId === noteId ? connection.toNoteId : connection.fromNoteId);
    visits.push({ day: at, kind: exercise.kind, question: connection ? relateQuestion(connection, noteId, neighbour!.title) : note.title });
    reviews.push({ noteId, rating: 'Easy', reviewedAt: now.toISOString(), exercise: exercise.kind, connectionId: connection?.id } as unknown as SavedReview);
    const gap = ratingGaps(data, settings, now).Easy;
    data = rateNote(data, 'Easy', settings, now);
    at += gap;
  }
  return visits;
}
