import {
  byDueDate,
  longestGaps,
  reviewRatings,
  reviewStreak,
  schedulingSettings,
  type ContentDocument,
  type Exercise as AskedExercise,
  type ExerciseKind,
  type ReviewRating,
  type SchedulingSettings,
} from '@memorylab/core';
import { decks, dueNotes, getDocument, reviewDates, saveRating, settings, topics, type Database } from '@memorylab/storage';

import { topicPaths } from '@/decks/library';
import { deckTitle, deckTitles, ungrouped } from '@/notes/notes';

export const noDeck = 'none';

// The web's default when the settings hold no revisionNotesCount.
const defaultSessionLimit = 10;

export const sessionLimits = [5, 10, 15, 20, 25, 30];

export type RevisionSettings = { sessionLimit: number } & SchedulingSettings;

export function revisionSettings(db: Database, userId: string): RevisionSettings {
  const doc = settings(db, userId);
  return {
    sessionLimit: typeof doc?.revisionNotesCount === 'number' ? doc.revisionNotesCount : defaultSessionLimit,
    ...schedulingSettings(doc),
  };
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
  for (const note of dueNotes(db, userId)) {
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

export function sessionSize(due: number, sessionLimit: number) {
  return sessionLimit > 0 ? Math.min(due, sessionLimit) : due;
}

export function sessionNotes(db: Database, userId: string, deckKeys: Set<string>, sessionLimit: number) {
  const titles = deckTitles(db, userId);
  const picked = dueNotes(db, userId)
    .filter((note) => deckKeys.has(deckKey(note, titles)))
    .sort(byDueDate);
  return picked.slice(0, sessionSize(picked.length, sessionLimit));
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

export type ClozePart = { text: string } | { answer: string; blank: number };

export function clozeParts(text: string): ClozePart[] {
  const parts: ClozePart[] = [];
  const blanks = /\{\{([^}]+)\}\}/g;
  let last = 0;
  let blank = 0;
  for (const match of text.matchAll(blanks)) {
    if (match.index > last) parts.push({ text: text.slice(last, match.index) });
    parts.push({ answer: match[1], blank: ++blank });
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

export function againIn(days: number) {
  if (days < 30) return `Again in ${days} ${days === 1 ? 'day' : 'days'}`;
  if (days < 365) {
    const months = Math.round(days / 30);
    return `Again in ${months} ${months === 1 ? 'month' : 'months'}`;
  }
  const years = Math.round(days / 365);
  return `Again in ${years} ${years === 1 ? 'year' : 'years'}`;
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

const day = 24 * 60 * 60 * 1000;

function dueBefore(db: Database, userId: string, time: Date) {
  return dueNotes(db, userId, new Date(time.getTime() - 1)).length;
}

export function comingUp(db: Database, userId: string) {
  const now = new Date();
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const dayAfter = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 2);
  return {
    tomorrow: dueBefore(db, userId, dayAfter) - dueBefore(db, userId, tomorrow),
    week: dueNotes(db, userId, new Date(now.getTime() + 7 * day)).length - dueNotes(db, userId, now).length,
  };
}

export function notes(count: number) {
  return `${count} ${count === 1 ? 'note' : 'notes'}`;
}

export function minutesFor(cards: number) {
  return Math.max(1, Math.round(cards * 0.5));
}
