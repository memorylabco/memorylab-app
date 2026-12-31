import { plainText, searchRanges, type ContentDocument } from '@memorylab/core';
import { archivedDecks, decks, type Database } from '@memorylab/storage';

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

/** The kinds of card a note has. Clearing a card's text can leave it stored, empty. */
export function cardKinds(note: ContentDocument): string[] {
  const kinds = [];
  if (note.flashcard?.front || note.flashcard?.back) kinds.push('Flashcard');
  if (note.cloze?.text) kinds.push('Cloze');
  return kinds;
}

export const cardsLabel = (note: ContentDocument) => cardKinds(note).join(' · ') || 'No cards yet';

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function startOfDay(time: number) {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function editedLabel(editedAt: number, now: number): string {
  const days = Math.round((startOfDay(now) - startOfDay(editedAt)) / 86_400_000);
  const date = new Date(editedAt);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return weekdays[date.getDay()];
  const dayMonth = `${date.getDate()} ${months[date.getMonth()]}`;
  return date.getFullYear() === new Date(now).getFullYear() ? dayMonth : `${dayMonth} ${date.getFullYear()}`;
}

/** `editedLabel` as it reads within a sentence. */
export const dayLabel = (at: number, now: number) => editedLabel(at, now).replace(/^(Today|Yesterday)$/, (day) => day.toLowerCase());

const lead = 40;
const length = 200;

// Starts the snippet a little before the first match, so the match shows in two lines.
export function snippet(text: string, query: string): string {
  const flat = text.replace(/\n/g, ' ');
  const at = searchRanges(flat, query)[0]?.start ?? -1;
  if (at <= lead) return flat.slice(0, length);
  const space = flat.indexOf(' ', at - lead);
  const start = space >= 0 && space < at ? space + 1 : at;
  return `…${flat.slice(start, start + length)}`;
}

export function matches(text: string, query: string): { text: string; match: boolean }[] {
  const parts = [];
  let from = 0;
  for (const { start, end } of searchRanges(text, query)) {
    if (start > from) parts.push({ text: text.slice(from, start), match: false });
    parts.push({ text: text.slice(start, end), match: true });
    from = end;
  }
  if (from < text.length || !parts.length) parts.push({ text: text.slice(from), match: false });
  return parts;
}
