import { localDays, plainText, shortDate } from '@memorylab/core';

import { timeAgo } from '../timeAgo';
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

const daysAsDays = 30;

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
    edited: typeof row.editedAt === 'number' ? timeAgo(row.editedAt, now) : '—',
  };
}

export const cardCount = (rows: DeckNoteRow[]) => rows.reduce((sum, row) => sum + Number(row.flashcard) + Number(row.cloze), 0);

export const dueThisWeek = (rows: DeckNoteRow[]) => rows.filter((row) => row.dueThisWeek).length;
