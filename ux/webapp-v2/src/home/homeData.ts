import {
  deckSwatches,
  localDate,
  notesFoundHard,
  reviewsPerDay,
  reviewStreak,
  reviewWeek,
  type ContentDocument,
  type ReviewRating,
  type SavedReview,
  type WeekDay,
} from '@memorylab/core';

import { topicPaths } from '../frame/topicPaths';

/** Up next's "soon": today and the six local days after it. */
export const soonDays = 7;
const upNextLimit = 6;
/** The review dates "your last sessions" covers. */
export const hardSessions = 3;
const hardLimit = 5;
const recentLimit = 5;
const matureDays = 21;
const shownDueDecks = 3;

const dayMs = 86_400_000;

/** Calendar days from the local day `from` falls on to the one `to` falls on, whatever the time on either. */
function localDaysBetween(from: Date, to: Date): number {
  return Math.round((Date.parse(localDate(to)) - Date.parse(localDate(from))) / dayMs);
}

function addDays(time: Date, days: number): Date {
  return new Date(time.getFullYear(), time.getMonth(), time.getDate() + days);
}

const nextReview = (note: ContentDocument): Date | undefined => {
  const value = note.reviewData?.nextReviewDate;
  if (typeof value !== 'string') return undefined;
  const time = new Date(value);
  return Number.isNaN(time.getTime()) ? undefined : time;
};

const noteTitle = (note: ContentDocument) =>
  typeof note.title === 'string' && note.title.trim() ? note.title : 'Untitled note';

const deckTitle = (deck: ContentDocument) =>
  typeof deck.title === 'string' && deck.title.trim() ? deck.title : 'Untitled deck';

// Only core's swatches are drawn; any other stored colour falls back to the theme's.
function swatchOf(deck: ContentDocument | undefined): string | undefined {
  const color = deck?.customization?.color;
  return deckSwatches.find((swatch) => typeof color === 'string' && swatch.hex.toLowerCase() === color.toLowerCase())
    ?.hex;
}

function topicTitles(topics: ContentDocument[]): Map<string, string> {
  return new Map([...topicPaths(topics)].map(([id, path]) => [id, path.join(' › ')]));
}

export const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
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
const short = (name: string) => name.slice(0, 3);

function greeting(now: Date) {
  const hour = now.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

const longDate = (now: Date) => `${weekdays[now.getDay()]}, ${now.getDate()} ${months[now.getMonth()]}`;

const dayFromDate = (date: string) => new Date(`${date}T00:00:00`);

export type HomeSources = {
  now: Date;
  dueToday: ContentDocument[];
  dueSoon: ContentDocument[];
  notes: ContentDocument[];
  decks: ContentDocument[];
  archivedDecks: ContentDocument[];
  topics: ContentDocument[];
  reviews: SavedReview[];
  reviewDates: string[];
};

export type DueSlice = { key: string; title: string; color?: string; due: number };
export type StreakDay = WeekDay & { future: boolean; label: string };
export type UpNextDeck = { id: string; title: string; color?: string; meta: string; due: number; when: string };
export type Bar = { day: string; letter: string; count: number; today: boolean; future: boolean };
export type Buckets = { new: number; learning: number; young: number; mature: number };
export type RecentNote = { id: string; title: string; color?: string; deck: string; kinds: string; when: string };
/** The local day the soonest of the notes not yet due come up, and how many do then. */
export type NextDue = { count: number; when: string };
export type HardNote = { id: string; title: string; deck: string; rating: ReviewRating };

export type Home = {
  greeting: string;
  date: string;
  due: number;
  dueDecks: number;
  dueSlices: DueSlice[];
  revisedToday: number;
  dueTomorrow: number;
  nextDue?: NextDue;
  streak: { days: number; reviewedToday: boolean; everReviewed: boolean; twoWeeks: StreakDay[] };
  week: { range: string; captured: number; revised: number; bars: Bar[] };
  upNext: UpNextDeck[];
  ungrouped: number;
  buckets: Buckets;
  noteCount: number;
  recent: RecentNote[];
  hard: HardNote[];
};

function dueSlices(dueToday: ContentDocument[], deckById: Map<string, ContentDocument>): DueSlice[] {
  const counts = new Map<ContentDocument, number>();
  let ungrouped = 0;
  for (const note of dueToday) {
    const deck = deckById.get(note.topicId);
    if (deck) counts.set(deck, (counts.get(deck) ?? 0) + 1);
    else ungrouped += 1;
  }
  const decks = [...counts]
    .map(([deck, due]): DueSlice => ({ key: deck.id, title: deckTitle(deck), color: swatchOf(deck), due }))
    .sort((a, b) => b.due - a.due || a.title.localeCompare(b.title));
  const rest = decks.slice(shownDueDecks);
  return [
    ...decks.slice(0, shownDueDecks),
    ...(rest.length > 0
      ? [{ key: 'more', title: plural(rest.length, 'more deck'), due: rest.reduce((sum, s) => sum + s.due, 0) }]
      : []),
    ...(ungrouped > 0 ? [{ key: 'ungrouped', title: 'Ungrouped', due: ungrouped }] : []),
  ];
}

function dueWhen(days: number, on: Date) {
  return days === 1 ? 'Due tomorrow' : `Due ${short(weekdays[on.getDay()]!)}`;
}

function upNext(sources: HomeSources, paths: Map<string, string>, notesByDeck: Map<unknown, number>): UpNextDeck[] {
  const { now, dueToday, dueSoon, decks } = sources;
  const todayByDeck = new Map<unknown, number>();
  for (const note of dueToday) todayByDeck.set(note.topicId, (todayByDeck.get(note.topicId) ?? 0) + 1);
  const soonestByDeck = new Map<unknown, number>();
  for (const note of dueSoon) {
    const next = nextReview(note);
    if (!next) continue;
    const days = localDaysBetween(now, next);
    if (days < 1) continue;
    soonestByDeck.set(note.topicId, Math.min(days, soonestByDeck.get(note.topicId) ?? Infinity));
  }
  return decks
    .map((deck) => {
      const due = todayByDeck.get(deck.id) ?? 0;
      const soonest = soonestByDeck.get(deck.id);
      const notes = plural(notesByDeck.get(deck.id) ?? 0, 'note');
      const topic = paths.get(deck.topicId);
      return {
        id: deck.id,
        title: deckTitle(deck),
        color: swatchOf(deck),
        meta: topic ? `${notes} · ${topic}` : notes,
        due,
        soonest,
        when: due > 0 ? `${due} due` : soonest ? dueWhen(soonest, addDays(now, soonest)) : '',
      };
    })
    .filter((deck) => deck.due > 0 || deck.soonest !== undefined)
    .sort((a, b) => b.due - a.due || (a.soonest ?? 0) - (b.soonest ?? 0) || a.title.localeCompare(b.title))
    .slice(0, upNextLimit)
    .map(({ soonest: _soonest, ...deck }) => deck);
}

/** New: never revised. Learning: revised once or twice. Then Young or Mature by the local days to the next review. */
function bucketOf(note: ContentDocument, now: Date): keyof Buckets {
  const revisions = typeof note.reviewData?.repetitions === 'number' ? note.reviewData.repetitions : 0;
  if (revisions < 1) return 'new';
  if (revisions <= 2) return 'learning';
  const next = nextReview(note);
  return next && localDaysBetween(now, next) >= matureDays ? 'mature' : 'young';
}

function week(sources: HomeSources): Home['week'] {
  const { now, reviews, notes } = sources;
  const days = reviewWeek([], now);
  const today = localDate(now);
  const perDay = reviewsPerDay(reviews);
  const bars = days.map((day, i) => ({
    day: weekdays[(i + 1) % 7]!,
    letter: weekdays[(i + 1) % 7]![0]!,
    count: perDay.get(day.date) ?? 0,
    today: day.today,
    future: day.date > today,
  }));
  const first = days[0]!.date;
  const last = days[6]!.date;
  const captured = notes.filter((note) => {
    if (typeof note.createdAt !== 'number') return false;
    const date = localDate(new Date(note.createdAt));
    return date >= first && date <= last;
  }).length;
  const [monday, sunday] = [dayFromDate(first), dayFromDate(last)];
  const range =
    monday.getMonth() === sunday.getMonth()
      ? `${monday.getDate()}–${sunday.getDate()} ${short(months[sunday.getMonth()]!)}`
      : `${monday.getDate()} ${short(months[monday.getMonth()]!)} – ${sunday.getDate()} ${short(months[sunday.getMonth()]!)}`;
  return { range, captured, revised: bars.reduce((sum, bar) => sum + (bar.future ? 0 : bar.count), 0), bars };
}

function streak(sources: HomeSources): Home['streak'] {
  const { now, reviewDates } = sources;
  const today = localDate(now);
  const twoWeeks = [...reviewWeek(reviewDates, addDays(now, -7)), ...reviewWeek(reviewDates, now)].map((day) => {
    const on = dayFromDate(day.date);
    return {
      ...day,
      today: day.date === today,
      future: day.date > today,
      label: `${weekdays[on.getDay()]} ${on.getDate()} ${months[on.getMonth()]}`,
    };
  });
  return { days: reviewStreak(reviewDates, now), reviewedToday: reviewDates.includes(today), everReviewed: reviewDates.length > 0, twoWeeks };
}

function dueOn(days: number, now: Date): string {
  if (days === 1) return 'tomorrow';
  const on = addDays(now, days);
  if (days < 7) return `on ${weekdays[on.getDay()]}`;
  const date = `on ${on.getDate()} ${months[on.getMonth()]}`;
  return on.getFullYear() === now.getFullYear() ? date : `${date} ${on.getFullYear()}`;
}

function nextDue({ now, notes, archivedDecks }: HomeSources): NextDue | undefined {
  const paused = new Set<unknown>(archivedDecks.map((deck) => deck.id));
  const days = notes.flatMap((note) => {
    const next = paused.has(note.topicId) ? undefined : nextReview(note);
    const ahead = next ? localDaysBetween(now, next) : 0;
    return ahead > 0 ? [ahead] : [];
  });
  if (days.length === 0) return undefined;
  const soonest = days.reduce((least, ahead) => Math.min(least, ahead));
  return { count: days.filter((ahead) => ahead === soonest).length, when: dueOn(soonest, now) };
}

export function whenCaptured(createdAt: unknown, now: Date): string {
  if (typeof createdAt !== 'number') return '';
  const made = new Date(createdAt);
  const days = localDaysBetween(made, now);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return short(weekdays[made.getDay()]!);
  return `${made.getDate()} ${short(months[made.getMonth()]!)}`;
}

function kindsOf(note: ContentDocument): string {
  const kinds = [
    note.flashcard?.front || note.flashcard?.back ? 'Flashcard' : '',
    note.cloze?.text ? 'cloze' : '',
  ].filter(Boolean);
  if (kinds.length === 0) return 'No cards';
  const joined = kinds.join(', ');
  return joined[0]!.toUpperCase() + joined.slice(1);
}

function latestRatings(reviews: SavedReview[]): Map<string, SavedReview> {
  const latest = new Map<string, SavedReview>();
  for (const review of reviews) {
    const current = latest.get(review.noteId);
    const later =
      !current ||
      review.date > current.date ||
      (review.date === current.date && review.reviewedAt > current.reviewedAt);
    if (later) latest.set(review.noteId, review);
  }
  return latest;
}

export function readHome(sources: HomeSources): Home {
  const { now, dueToday, dueSoon, notes, decks, archivedDecks, topics, reviews } = sources;
  const deckById = new Map(decks.map((deck) => [deck.id, deck]));
  const anyDeck = new Map([...decks, ...archivedDecks].map((deck) => [deck.id, deck]));
  const archivedDeckIds = new Set<unknown>(archivedDecks.map((deck) => deck.id));
  const paths = topicTitles(topics);
  const notesByDeck = new Map<unknown, number>();
  for (const note of notes) notesByDeck.set(note.topicId, (notesByDeck.get(note.topicId) ?? 0) + 1);
  const deckName = (note: ContentDocument) => {
    const deck = typeof note.topicId === 'string' ? anyDeck.get(note.topicId) : undefined;
    return deck ? deckTitle(deck) : 'Not in a deck';
  };

  const buckets: Buckets = { new: 0, learning: 0, young: 0, mature: 0 };
  for (const note of notes) buckets[bucketOf(note, now)] += 1;

  const slices = dueSlices(dueToday, deckById);
  const noteById = new Map(notes.map((note) => [note.id, note]));
  const latest = latestRatings(reviews);

  return {
    greeting: greeting(now),
    date: longDate(now),
    due: dueToday.length,
    dueDecks: new Set(dueToday.filter((note) => deckById.has(note.topicId)).map((note) => note.topicId)).size,
    dueSlices: slices,
    revisedToday: reviewsPerDay(reviews).get(localDate(now)) ?? 0,
    dueTomorrow: dueSoon.filter((note) => {
      const next = nextReview(note);
      return next !== undefined && localDaysBetween(now, next) === 1;
    }).length,
    nextDue: nextDue(sources),
    streak: streak(sources),
    week: week(sources),
    upNext: upNext(sources, paths, notesByDeck),
    ungrouped: notes.filter((note) => typeof note.topicId !== 'string' || !anyDeck.has(note.topicId)).length,
    buckets,
    noteCount: notes.length,
    recent: [...notes]
      .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0) || a.id.localeCompare(b.id))
      .slice(0, recentLimit)
      .map((note) => {
        const deck = typeof note.topicId === 'string' ? anyDeck.get(note.topicId) : undefined;
        return {
          id: note.id,
          title: noteTitle(note),
          color: swatchOf(deck),
          deck: deckName(note),
          kinds: kindsOf(note),
          when: whenCaptured(note.createdAt, now),
        };
      }),
    hard: notesFoundHard(reviews, hardSessions)
      .flatMap((id) => {
        const note = noteById.get(id);
        return note && !archivedDeckIds.has(note.topicId) ? [{ id, title: noteTitle(note), deck: deckName(note), rating: latest.get(id)!.rating }] : [];
      })
      .slice(0, hardLimit),
  };
}
