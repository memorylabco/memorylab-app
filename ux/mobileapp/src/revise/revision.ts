import {
  byDueDate,
  calculateReviewData,
  DEFAULT_HARD_INTERVAL_MULTIPLIER,
  reviewStreak,
  type ContentDocument,
  type ReviewResponse,
} from '@memorylab/core';

import { topicPaths } from '@/decks/library';
import {
  decks,
  dueNotes,
  getDocument,
  recordReviewDay,
  reviewDates,
  settings,
  topics,
  updateDocument,
} from '@/storage/content';
import { deckTitle, deckTitles, ungrouped } from '@/notes/notes';
import type { Database } from '@/storage/database';

export const noDeck = 'none';

// The web's default when the settings hold no revisionNotesCount.
const defaultSessionLimit = 10;

export const sessionLimits = [5, 10, 15, 20, 25, 30];

// Written out, as steps of 0.1 added up drift off the values the web stores.
export const hardIntervalMultipliers = [0.5, 0.6, 0.7, 0.8, 0.9, 1.0];

export type RevisionSettings = { sessionLimit: number; hardIntervalMultiplier: number };

export function revisionSettings(db: Database, userId: string): RevisionSettings {
  const doc = settings(db, userId);
  return {
    sessionLimit: typeof doc?.revisionNotesCount === 'number' ? doc.revisionNotesCount : defaultSessionLimit,
    hardIntervalMultiplier:
      typeof doc?.hardIntervalMultiplier === 'number' ? doc.hardIntervalMultiplier : DEFAULT_HARD_INTERVAL_MULTIPLIER,
  };
}

/** Shows a multiplier as "× 0.5", in full if it is off the web's steps. */
export function times(multiplier: number) {
  const step = multiplier.toFixed(1);
  return `× ${Number(step) === multiplier ? step : multiplier}`;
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

export type Exercise = 'flashcard' | 'cloze' | 'note';

// The order the web picks a note's exercise in.
export function exercisesOf(note: ContentDocument): Exercise[] {
  const exercises: Exercise[] = [];
  if (note.flashcard?.front || note.flashcard?.back) exercises.push('flashcard');
  if (note.cloze?.text) exercises.push('cloze');
  exercises.push('note');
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

export function nextInterval(note: ContentDocument, response: ReviewResponse, hardIntervalMultiplier?: number) {
  return calculateReviewData(note.reviewData, response, hardIntervalMultiplier).interval;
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

// As on the web, a note another device has already moved past now is left as it is.
export function review(
  db: Database,
  userId: string,
  noteId: string,
  response: ReviewResponse,
  hardIntervalMultiplier?: number,
): 'reviewed' | 'skipped' {
  const current = getDocument(db, userId, noteId);
  if (!current || current.isArchived === true) return 'skipped';
  const next = current.reviewData?.nextReviewDate;
  if (typeof next === 'string' && next > new Date().toISOString()) return 'skipped';
  updateDocument(db, userId, noteId, {
    reviewData: calculateReviewData(current.reviewData, response, hardIntervalMultiplier),
  });
  recordReviewDay(db, userId, new Date());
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
