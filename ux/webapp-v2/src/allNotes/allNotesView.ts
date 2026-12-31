import { plainText } from '@memorylab/core';

import { whenCaptured } from '../home/homeData';
import { sameTag } from '../notes/details/fields';
import { openingLength, type NoteRow, type NotesList } from './notesList';

export const filters = ['all', 'ungrouped', 'due', 'no-cards'] as const;
export type Filter = (typeof filters)[number];

export const filterLabels: Record<Filter, string> = {
  all: 'All',
  ungrouped: 'Ungrouped',
  due: 'Due',
  'no-cards': 'No cards',
};

export const filterFrom = (param: string | null): Filter =>
  filters.find((filter) => filter !== 'all' && filter === param) ?? 'all';

export type ListedNote = {
  id: string;
  title: string;
  /** The start of the note's markdown, for `previewOf` to turn into text for the rows drawn. */
  opening: unknown;
  /** Undefined when the note's deck id names no deck. */
  deck?: { title: string; color?: string };
  kinds: string;
  created: string;
  in: Record<Filter, boolean>;
};

/** `notes` and `counts` cover the notes matching the text and tag filters; `total` and `decks` cover every note. */
export type NotesView = { notes: ListedNote[]; counts: Record<Filter, number>; total: number; decks: number };

const titled = (title: unknown, fallback: string) => (typeof title === 'string' && title.trim() ? title : fallback);

/** One line of the note's text, from the start of its markdown. */
export const previewOf = (opening: unknown) =>
  typeof opening === 'string' ? plainText(opening, { cut: opening.length >= openingLength }).replace(/\s+/g, ' ').trim() : '';

function kindsOf(note: NoteRow): string {
  const kinds = [note.flashcard ? 'Flashcard' : '', note.cloze ? 'Cloze' : ''].filter(Boolean);
  return kinds.length > 0 ? kinds.join(' · ') : 'No cards';
}

/** The notes as All notes lists them, with what each filter would show, all as Home and the sidebar count them. */
export function notesView(list: NotesList, now: Date, matching?: ReadonlySet<string>, tag?: string): NotesView {
  const decks = new Map(list.decks.map((deck) => [deck.id, deck]));
  // As Home counts a note due today: due before the next local day starts, and not in an archived deck.
  const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toISOString();
  const counts: Record<Filter, number> = { all: 0, ungrouped: 0, due: 0, 'no-cards': 0 };
  const inDecks = new Set<string>();

  const tagged = tag === undefined ? undefined : new Set(list.notes.filter((note) => note.tags.some((kept) => sameTag(kept, tag))).map((note) => note.id));

  const notes = list.notes.map((note): ListedNote => {
    const deck = note.deckId === null ? undefined : decks.get(note.deckId);
    if (deck) inDecks.add(deck.id);
    return {
      id: note.id,
      title: titled(note.title, 'Untitled note'),
      opening: note.opening,
      deck: deck && {
        title: titled(deck.title, 'Untitled deck'),
        ...(typeof deck.color === 'string' ? { color: deck.color } : {}),
      },
      kinds: kindsOf(note),
      created: whenCaptured(note.createdAt, now),
      in: {
        all: true,
        ungrouped: !deck,
        due: note.nextReviewDate !== null && note.nextReviewDate < endOfToday && !deck?.archived,
        'no-cards': !note.flashcard && !note.cloze,
      },
    };
  });
  const shown = notes.filter((note) => (matching?.has(note.id) ?? true) && (tagged?.has(note.id) ?? true));
  for (const note of shown) for (const filter of filters) if (note.in[filter]) counts[filter] += 1;
  return { notes: shown, counts, total: notes.length, decks: inDecks.size };
}
