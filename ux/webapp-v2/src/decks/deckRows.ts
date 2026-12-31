import { plainText } from '@memorylab/core';

import type { DeckNoteRow } from './deckContent';

export type Filter = 'all' | 'due' | 'cards' | 'bare';

export type NoteRow = {
  id: string;
  title: string;
  snippet: string;
  kinds: string;
  tags: string;
  next: string;
  due: boolean;
  edited: string;
};

export const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayMs = 86_400_000;
const hourMs = 3_600_000;
const minuteMs = 60_000;
const daysAsDays = 30;
const weeksAsWeeks = 5;

const startOfDay = (time: Date) => new Date(time.getFullYear(), time.getMonth(), time.getDate()).getTime();
/** How many local days `to` falls after `from`. */
export const localDays = (from: Date, to: Date) => Math.round((startOfDay(to) - startOfDay(from)) / dayMs);

export function shortDate(time: Date, now: Date) {
  const day = `${time.getDate()} ${months[time.getMonth()]}`;
  return time.getFullYear() === now.getFullYear() ? day : `${day} ${time.getFullYear()}`;
}

const noteTitle = (title: unknown) => (typeof title === 'string' && title.trim() ? title : 'Untitled note');

function kindsOf(row: DeckNoteRow) {
  const kinds = [row.flashcard && 'Flashcard', row.cloze && 'Cloze'].filter(Boolean);
  return kinds.length > 0 ? kinds.join(' · ') : 'No cards';
}

function tagsOf(tags: unknown) {
  const named = Array.isArray(tags) ? tags.filter((tag): tag is string => typeof tag === 'string' && tag !== '') : [];
  return named.length > 0 ? named.map((tag) => `#${tag}`).join(' ') : '—';
}

// An archived deck's notes don't come up for revision.
function nextReview(row: DeckNoteRow, now: Date, archived: boolean) {
  if (archived) return '—';
  if (row.dueToday) return 'Due today';
  const time = row.nextReview === null ? undefined : new Date(row.nextReview);
  if (!time || Number.isNaN(time.getTime())) return '—';
  const days = localDays(now, time);
  if (days <= 1) return 'Tomorrow';
  return days <= daysAsDays ? `In ${days} days` : shortDate(time, now);
}

function edited(updatedAt: unknown, now: Date) {
  if (typeof updatedAt !== 'number') return '—';
  const time = new Date(updatedAt);
  const ago = now.getTime() - updatedAt;
  const days = localDays(time, now);
  if (ago < minuteMs) return 'Just now';
  if (ago < hourMs) return `${Math.floor(ago / minuteMs)} min ago`;
  if (days <= 0) return `${Math.floor(ago / hourMs)} h ago`;
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < weeksAsWeeks) return weeks === 1 ? '1 week ago' : `${weeks} weeks ago`;
  return shortDate(time, now);
}

const byNextReview = (a: DeckNoteRow, b: DeckNoteRow) => {
  if (a.nextReview === b.nextReview) return 0;
  if (a.nextReview === null) return 1;
  if (b.nextReview === null) return -1;
  return a.nextReview < b.nextReview ? -1 : 1;
};

const filters: Record<Filter, (row: DeckNoteRow) => boolean> = {
  all: () => true,
  due: (row) => row.dueToday,
  cards: (row) => row.flashcard || row.cloze,
  bare: (row) => !row.flashcard && !row.cloze,
};

export function filterCounts(rows: DeckNoteRow[]): Record<Filter, number> {
  const count = (filter: Filter) => rows.filter(filters[filter]).length;
  return { all: rows.length, due: count('due'), cards: count('cards'), bare: count('bare') };
}

/** The rows a filter and a search leave, soonest review first. */
export function shownRows(rows: DeckNoteRow[], filter: Filter, matches: string[] | null): DeckNoteRow[] {
  const matching = matches && new Set(matches);
  return rows
    .filter((row) => filters[filter](row) && (!matching || matching.has(row.id)))
    .map((row) => ({ row, title: noteTitle(row.title) }))
    .sort((a, b) => byNextReview(a.row, b.row) || a.title.localeCompare(b.title) || a.row.id.localeCompare(b.row.id))
    .map(({ row }) => row);
}

export function noteRow(row: DeckNoteRow, now: Date, archived: boolean): NoteRow {
  return {
    id: row.id,
    title: noteTitle(row.title),
    snippet: 'text' in row.opening ? row.opening.text : (plainText(row.opening.markdown).split('\n')[0] ?? ''),
    kinds: kindsOf(row),
    tags: tagsOf(row.tags),
    next: nextReview(row, now, archived),
    due: row.dueToday,
    edited: edited(row.updatedAt, now),
  };
}

export const cardCount = (rows: DeckNoteRow[]) => rows.reduce((sum, row) => sum + Number(row.flashcard) + Number(row.cloze), 0);

export const dueThisWeek = (rows: DeckNoteRow[]) => rows.filter((row) => row.dueThisWeek).length;
