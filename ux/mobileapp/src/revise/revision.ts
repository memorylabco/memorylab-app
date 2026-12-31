import {
  byDueDate,
  longestGaps,
  noSessionLimit,
  reviewRatings,
  reviewStreak,
  schedulingSettings,
  sessionLimitOf,
  sessionSize,
  type ContentDocument,
  type Exercise as AskedExercise,
  type ExerciseKind,
  type ReviewRating,
  type SchedulingSettings,
} from '@memorylab/core';
import { archivedDecks, decks, getDocument, noteCountsByDeck, notesDueToday, notesDueWithin, notesWithIds, reviewDates, saveRating, settings, topics, type Database } from '@memorylab/storage';

import { topicPaths } from '@/decks/library';
import { deckTitle, deckTitles, ungrouped } from '@/notes/notes';

export const noDeck = 'none';

export const sessionLimits = [5, 10, 15, 20, 25, 30, noSessionLimit];

export type RevisionSettings = { sessionLimit: number } & SchedulingSettings;

export function revisionSettings(db: Database, userId: string): RevisionSettings {
  const doc = settings(db, userId);
  return { sessionLimit: sessionLimitOf(doc), ...schedulingSettings(doc) };
}

export function sessionLimitName(sessionLimit: number) {
  return sessionLimit === noSessionLimit ? 'All due' : String(sessionLimit);
}

export function percent(targetRecall: number) {
  return `${Math.round(targetRecall * 100)}%`;
}

export function longestGapName(days: number) {
  if (days === longestGaps[longestGaps.length - 1]) return 'No limit';
  const years = Math.round(days / 365);
  return `${years} ${years === 1 ? 'year' : 'years'}`;
}

export function ratingsOffered({ forgotButton }: SchedulingSettings): ReviewRating[] {
  return reviewRatings.filter((rating) => forgotButton || rating !== 'Forgot');
}

export type DueDeck = { key: string; title: string; topic?: string; color?: string; due: number };

function deckKey(note: ContentDocument, titles: Map<string, string>) {
  return deckTitle(note, titles) === undefined ? noDeck : (note.topicId as string);
}

export function dueDecks(db: Database, userId: string): DueDeck[] {
  const allDecks = decks(db, userId);
  const titles = deckTitles(db, userId);
  const paths = topicPaths(topics(db, userId));
  const counts = new Map<string, number>();
  for (const note of notesDueToday(db, userId)) {
    const key = deckKey(note, titles);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const rows: DueDeck[] = allDecks
    .filter((d) => counts.has(d.id))
    .map((d) => ({
      key: d.id,
      title: titles.get(d.id) || 'Untitled deck',
      topic: paths.get(d.topicId),
      color: typeof d.customization?.color === 'string' ? d.customization.color : undefined,
      due: counts.get(d.id)!,
    }))
    .sort((a, b) => a.title.localeCompare(b.title));
  const loose = counts.get(noDeck);
  if (loose) rows.push({ key: noDeck, title: ungrouped, due: loose });
  return rows;
}

export function sessionNotes(db: Database, userId: string, deckKeys: Set<string>, sessionLimit: number) {
  const titles = deckTitles(db, userId);
  const picked = notesDueToday(db, userId)
    .filter((note) => deckKeys.has(deckKey(note, titles)))
    .sort(byDueDate);
  return picked.slice(0, sessionSize(picked.length, sessionLimit));
}

/** The notes with these ids in their order, due or not, but for any archived, deleted or in an archived deck. */
export function notesToPractise(db: Database, userId: string, ids: string[]): ContentDocument[] {
  const paused = new Set(archivedDecks(db, userId).map((deck) => deck.id));
  const found = new Map(notesWithIds(db, userId, ids).map((note) => [note.id, note]));
  return [...new Set(ids)].flatMap((id) => {
    const note = found.get(id);
    return note && !paused.has(note.topicId) ? [note] : [];
  });
}

/** The kinds a card's menu can show its note as. */
export type Exercise = Extract<ExerciseKind, 'flashcard' | 'cloze' | 'recall'>;

export function exercisesOf(note: ContentDocument): Exercise[] {
  const exercises: Exercise[] = [];
  if (note.flashcard?.front || note.flashcard?.back) exercises.push('flashcard');
  if (note.cloze?.text) exercises.push('cloze');
  exercises.push('recall');
  return exercises;
}

export type ShownReview = { next: unknown; last: unknown };

// Every rating sets both dates, so together they tell one review from another.
export function shownReview(note: ContentDocument): ShownReview {
  return { next: note.reviewData?.nextReviewDate, last: note.reviewData?.lastReviewDate };
}

// A note another device has reviewed since its card was shown is left as that device left it.
export function review(
  db: Database,
  userId: string,
  noteId: string,
  shown: ShownReview,
  rating: ReviewRating,
  exercise: AskedExercise,
  settings: SchedulingSettings,
): 'reviewed' | 'skipped' {
  const current = getDocument(db, userId, noteId);
  if (!current || current.isArchived === true) return 'skipped';
  const stored = shownReview(current);
  if (stored.next !== shown.next || stored.last !== shown.last) return 'skipped';
  saveRating(db, userId, noteId, rating, exercise, settings);
  return 'reviewed';
}

export function streak(db: Database, userId: string) {
  return reviewStreak(reviewDates(db, userId), new Date());
}

/** Counts the notes due today, tomorrow, and in the 7 days after today. */
export function comingUp(db: Database, userId: string) {
  const now = new Date();
  const dueWithin = (days: number) => notesDueWithin(db, userId, days, now).length;
  const due = dueWithin(1);
  return { due, tomorrow: dueWithin(2) - due, week: dueWithin(8) - due };
}

export function hasNotes(db: Database, userId: string) {
  return noteCountsByDeck(db, userId).length > 0;
}

export function notes(count: number) {
  return `${count} ${count === 1 ? 'note' : 'notes'}`;
}

export function minutesFor(cards: number) {
  return Math.max(1, Math.round(cards * 0.5));
}
