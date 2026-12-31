import { editedAtOf, plainText, searchTerms } from '@memorylab/core';
import { columnsHoldWords, notesDueTodayByDeck, noteCountsByDeck, topics, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { and, eq } from 'drizzle-orm';

import { topicPaths } from '../frame/topicPaths';

/** The start of a note, as markdown, or as plain text when its first line is long. */
export type Opening = { markdown: string } | { text: string };

/** A row of the deck's table: what it shows of a note, without the note's text. */
export type DeckNoteRow = {
  id: string;
  title: unknown;
  opening: Opening;
  flashcard: boolean;
  cloze: boolean;
  tags: unknown;
  nextReview: string | null;
  editedAt: unknown;
  dueToday: boolean;
  dueThisWeek: boolean;
};

export type DeckContent =
  | { state: 'missing' }
  | { state: 'deleted' }
  | {
      state: 'active' | 'archived';
      title: unknown;
      color: unknown;
      topicId: string | null;
      topicPath: string[];
      notes: number;
      dueToday: number;
      rows: DeckNoteRow[];
    };

/** Up next's "soon" on Home: today and the six local days after it. */
const weekDays = 7;

// More than a row has room for.
const openingLimit = 400;

// A code fence, a rule, or a line of only quote, heading, list or task marks, has no text of its own.
const textless = /^\s*(```|~~~|([-*_]\s*){3,}$|(>\s*|#{1,6}(\s+|$)|([-*+]|\d+[.)])(\s+|$)|\[[ xX]\](\s+|$))*$)/;

const linkDefinition = /^[ \t>]*\[[^\]\n]+\]:/m;

// Every write in any tab reads the deck again, and plain text is slow over thousands of long lines.
const longOpenings = new Map<string, { markdown: string; text: string }>();
const longOpeningsKept = 10_000;

function longOpening(noteId: string, markdown: string) {
  const kept = longOpenings.get(noteId);
  if (kept?.markdown === markdown) return kept.text;
  if (longOpenings.size >= longOpeningsKept) longOpenings.clear();
  const text = (plainText(markdown).split('\n')[0] ?? '').slice(0, openingLimit);
  longOpenings.set(noteId, { markdown, text });
  return text;
}

/**
 * The note's markdown up to the end of its first block with text, for the page to turn into plain text. A longer one
 * is turned into plain text here, before it is cut, so no link, emphasis or code span is cut in half.
 */
function openingOf(noteId: string, markdown: string): Opening {
  let start = 0;
  for (;;) {
    const end = markdown.indexOf('\n', start);
    const last = end === -1;
    if (last || !textless.test(markdown.slice(start, end))) {
      const blank = last ? -1 : markdown.slice(end).search(/\n[ \t]*\n/);
      const opening = blank === -1 ? markdown : markdown.slice(0, end + blank);
      // A link by reference needs its address, which can be anywhere in the note.
      const read = linkDefinition.test(markdown) ? markdown : opening;
      if (read.length <= openingLimit) return { markdown: read };
      return { text: longOpening(noteId, read) };
    }
    start = end + 1;
  }
}

// The day's end as storage's due queries compute it, so the rows and the counts agree.
const endOfDay = (now: Date, days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days).toISOString();

const ofDeck = (userId: string, deckId: string) =>
  and(
    eq(content.userId, userId),
    eq(content.deleted, false),
    eq(content.contentType, 'note'),
    eq(content.archived, false),
    eq(content.topicId, deckId),
  );

// The page gets no note's text, which in a long deck would be megabytes on every write. Parsing each document here
// is quicker than having SQLite pick fields out of it, and the page turns only the rows it shows into plain text.
function deckRows(db: Database, userId: string, deckId: string, now: Date, archived: boolean): DeckNoteRow[] {
  const today = endOfDay(now, 1);
  const week = endOfDay(now, weekDays);
  return db
    .select({ document: content.document, nextReview: content.nextReviewDate })
    .from(content)
    .where(ofDeck(userId, deckId))
    .all()
    .map(({ document: note, nextReview }) => ({
      id: note.id,
      title: note.title,
      opening: openingOf(note.id, typeof note.content === 'string' ? note.content : ''),
      flashcard: Boolean(note.flashcard?.front || note.flashcard?.back),
      cloze: Boolean(note.cloze?.text),
      tags: note.tags,
      nextReview,
      editedAt: editedAtOf(note),
      dueToday: !archived && nextReview !== null && nextReview < today,
      dueThisWeek: !archived && nextReview !== null && nextReview < week,
    }));
}

export type DeckSearch = { search: string; ids: string[] };

/** The ids of the deck's notes whose title and markdown hold every word of `search`, and `search` trimmed, or null with no search. */
export function deckSearch(db: Database, userId: string, deckId: string, search: string): DeckSearch | null {
  const terms = searchTerms(search);
  if (!terms.phrase) return null;
  const ids = db
    .select({ id: content.id })
    .from(content)
    .where(and(ofDeck(userId, deckId), columnsHoldWords([content.titleLower, content.contentLower], terms)))
    .all()
    .map((row) => row.id);
  return { search: search.trim(), ids };
}

const countOf = (counts: { deckId: string | null; count: number }[], deckId: string) =>
  counts.find((row) => row.deckId === deckId)?.count ?? 0;

// One read for the deck and its rows, as every write in any tab reads it again, and the editor writes as you type.
export function deckContent(db: Database, userId: string, deckId: string, now: Date = new Date()): DeckContent {
  const deck = db
    .select({ document: content.document, deleted: content.deleted, archived: content.archived, contentType: content.contentType })
    .from(content)
    .where(and(eq(content.userId, userId), eq(content.id, deckId)))
    .get();
  if (!deck || deck.contentType !== 'deck') return { state: 'missing' };
  if (deck.deleted) return { state: 'deleted' };
  const topicId = deck.document.topicId;
  return {
    state: deck.archived ? 'archived' : 'active',
    title: deck.document.title,
    color: deck.document.customization?.color,
    topicId: typeof topicId === 'string' ? topicId : null,
    topicPath: (typeof topicId === 'string' && topicPaths(topics(db, userId)).get(topicId)) || [],
    notes: countOf(noteCountsByDeck(db, userId), deckId),
    dueToday: countOf(notesDueTodayByDeck(db, userId, now), deckId),
    rows: deckRows(db, userId, deckId, now, deck.archived),
  };
}
