import {
  deckColor,
  hardReviews,
  reviewStreak,
  reviewWeek,
  revisionWeek,
  settledCounts,
  weekdays,
  type ReviewRating,
  type RevisionWeek,
  type SavedReview,
  type SettledCounts,
  type WeekDay,
} from '@memorylab/core';
import { archivedDecks, decks, noteCountsByDeck, noteProgress, reviewDates, reviews, topics, type Database } from '@memorylab/storage';
import { countUngrouped, topicPaths } from '@/decks/library';
import { deckTitle, deckTitles, titleOf, ungrouped } from '@/notes/notes';
import { dueDecks, notesToPractise } from '@/revise/revision';

const shownDecks = 3;
// As on v2's Home.
export const hardSessions = 3;
const shownHard = 5;

export const firstNoteText = 'Memory Lab brings each note back for you to revise, just before you’d forget it.';

export type HomeDeck = { id: string; title: string; color?: string; notes: number; topic?: string; due: number };
export type HardNote = { id: string; title: string; deck: string; rating: ReviewRating };
export type Home = {
  notes: number;
  due: number;
  dueDecks: number;
  decks: HomeDeck[];
  ungrouped: number;
  streak: number;
  week: WeekDay[];
  progress: RevisionWeek;
  settled: SettledCounts;
  hard: HardNote[];
};

// Due counts come from the Revise picker's own query, so Home never offers a different number.
export function readHome(db: Database, userId: string, now: Date): Home {
  const due = dueDecks(db, userId);
  const dueByDeck = new Map(due.map((deck) => [deck.key, deck.due]));
  const paths = topicPaths(topics(db, userId));
  const counts = noteCountsByDeck(db, userId);
  const noteCounts = new Map(counts.map((row) => [row.deckId, row.count]));
  const active = decks(db, userId);

  const rows = active
    .map((deck) => ({
      id: deck.id,
      title: (typeof deck.title === 'string' && deck.title) || 'Untitled deck',
      color: deckColor(deck),
      notes: noteCounts.get(deck.id) ?? 0,
      topic: paths.get(deck.topicId),
      due: dueByDeck.get(deck.id) ?? 0,
    }))
    .sort((a, b) => b.due - a.due || a.title.localeCompare(b.title));
  const reviewed = reviewDates(db, userId);
  const rated = reviews(db, userId);
  const progress = noteProgress(db, userId);

  return {
    notes: [...noteCounts.values()].reduce((sum, count) => sum + count, 0),
    due: due.reduce((sum, deck) => sum + deck.due, 0),
    dueDecks: due.length,
    decks: rows.slice(0, shownDecks),
    ungrouped: countUngrouped(counts, [...active, ...archivedDecks(db, userId)]),
    streak: reviewStreak(reviewed, now),
    week: reviewWeek(reviewed, now),
    progress: revisionWeek(rated, progress, now),
    settled: settledCounts(progress, now),
    hard: foundHard(db, userId, rated),
  };
}

/** The notes marked Hard or Forgot in the last few sessions, latest first. */
function foundHard(db: Database, userId: string, rated: SavedReview[]): HardNote[] {
  const ratings = new Map(hardReviews(rated, hardSessions).map((review) => [review.noteId, review.rating]));
  if (ratings.size === 0) return [];
  const titles = deckTitles(db, userId);
  return notesToPractise(db, userId, [...ratings.keys()])
    .slice(0, shownHard)
    .map((note) => ({ id: note.id, title: titleOf(note), deck: deckTitle(note, titles) ?? ungrouped, rating: ratings.get(note.id)! }));
}

export function greeting(now: Date) {
  const hour = now.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export const weekFromMonday = [...weekdays.slice(1), weekdays[0]];

const months = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function longDate(now: Date) {
  return `${weekdays[now.getDay()]}, ${now.getDate()} ${months[now.getMonth()]}`;
}
