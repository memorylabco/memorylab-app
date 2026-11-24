import type { ContentDocument } from '@memorylab/core';

import { archivedDecks, decks } from '@/storage/content';
import type { Database } from '@/storage/database';

import { plainText } from './plainText';

export const ungrouped = 'Ungrouped';

// A note in an archived deck is still in that deck.
export function deckTitles(db: Database, userId: string): Map<string, string> {
  return new Map(
    [...decks(db, userId), ...archivedDecks(db, userId)].map((deck) => [
      deck.id,
      typeof deck.title === 'string' ? deck.title : '',
    ]),
  );
}

// A note whose deck was deleted, or never reached this phone, counts as having none.
export function deckTitle(note: ContentDocument, titles: Map<string, string>): string | undefined {
  return typeof note.topicId === 'string' ? titles.get(note.topicId) : undefined;
}

export function titleOf(note: ContentDocument): string {
  return typeof note.title === 'string' && note.title.trim() ? note.title : 'Untitled note';
}

export function textOf(note: ContentDocument): string {
  return typeof note.content === 'string' ? plainText(note.content) : '';
}

export function cardsLabel(note: ContentDocument): string {
  const cards = [];
  if (note.flashcard?.front || note.flashcard?.back) cards.push('Flashcard');
  if (note.cloze?.text) cards.push('Cloze');
  return cards.length ? cards.join(' · ') : 'No cards yet';
}

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function startOfDay(time: number) {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function editedLabel(updatedAt: number, now: number): string {
  const days = Math.round((startOfDay(now) - startOfDay(updatedAt)) / 86_400_000);
  const date = new Date(updatedAt);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return weekdays[date.getDay()];
  const dayMonth = `${date.getDate()} ${months[date.getMonth()]}`;
  return date.getFullYear() === new Date(now).getFullYear() ? dayMonth : `${dayMonth} ${date.getFullYear()}`;
}

// Lowercasing can lengthen a letter, and a final sigma's depends on its neighbours, so matches are found in the whole lowered text and mapped back.
function ranges(text: string, query: string): { start: number; end: number }[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const starts: number[] = [];
  const ends: number[] = [];
  let at = 0;
  for (const letter of text) {
    for (let unit = 0; unit < letter.toLowerCase().length; unit++) {
      starts.push(at);
      ends.push(at + letter.length);
    }
    at += letter.length;
  }
  const whole = text.toLowerCase();
  const lower = whole.length === starts.length ? whole : [...text].map((letter) => letter.toLowerCase()).join('');
  const found = [];
  for (let at = lower.indexOf(needle); at >= 0; at = lower.indexOf(needle, at + needle.length)) {
    found.push({ start: starts[at], end: ends[at + needle.length - 1] });
  }
  return found;
}

const lead = 40;
const length = 200;

// Starts the snippet a little before the first match, so the match shows in two lines.
export function snippet(text: string, query: string): string {
  const flat = text.replace(/\n/g, ' ');
  const at = ranges(flat, query)[0]?.start ?? -1;
  if (at <= lead) return flat.slice(0, length);
  const space = flat.indexOf(' ', at - lead);
  const start = space >= 0 && space < at ? space + 1 : at;
  return `…${flat.slice(start, start + length)}`;
}

export function matches(text: string, query: string): { text: string; match: boolean }[] {
  const parts = [];
  let from = 0;
  for (const { start, end } of ranges(text, query)) {
    if (start > from) parts.push({ text: text.slice(from, start), match: false });
    parts.push({ text: text.slice(start, end), match: true });
    from = end;
  }
  if (from < text.length || !parts.length) parts.push({ text: text.slice(from), match: false });
  return parts;
}
