import {
  holdsWords,
  pageContentText,
  pagePlainText,
  plainText,
  searchRank,
  searchRanges,
  searchTerms,
  searchText,
  tagsFound,
  topicPaths,
  type ContentDocument,
  type SearchTerms,
} from '@memorylab/core';
import { and, asc, desc, eq, inArray, or, sql, type SQL } from 'drizzle-orm';

import { allNotes, topics } from './content';
import type { Database } from './database';
import { content } from './schema';
import { bestFirst, columnsHoldWords } from './search';

export type SearchKind = 'note' | 'deck' | 'page';

export type SearchHit = {
  kind: SearchKind;
  id: string;
  title: string;
  /** The note's deck, the deck's topic or the page's parents. */
  context: string;
  /** Plain text around the first match, or the start of the text. */
  snippet: string;
  /** The note's tags that hold words its text doesn't, each after a #. */
  tags?: string[];
  color?: string;
  archived: boolean;
};

export type SearchGroup = { total: number; hits: SearchHit[] };

/** The query is the one these results answer, as a screen can still hold an earlier one's. */
export type SearchResults = { query: string; notes: SearchGroup; decks: SearchGroup; pages: SearchGroup };

// Enough to fill v2's dialog; the counts say how many more there are.
const shown = { notes: 20, decks: 5, pages: 10 };

const snippetLength = 160;
// A match ending this far in is in view without cutting the start.
const inView = 80;
const before = 30;

// SQLite reads a negative limit as none.
const noLimit = -1;

const field = (path: string) => sql`json_extract(${content.document}, ${path})`;

const titled = (title: unknown, fallback: string) => (typeof title === 'string' && title.trim() ? title : fallback);

const flat = (text: string) => text.replace(/\s+/g, ' ').trim();

/** The plain text around the first place `text` holds the query, or one of its words, or its start. */
function snippetOf(text: string, query: string): string {
  const line = flat(text);
  const { start: at, end } = searchRanges(line, query)[0] ?? { start: 0, end: 0 };
  let start = 0;
  if (end > inView) {
    const space = line.lastIndexOf(' ', at - before);
    // A long word, such as a link, would leave the match past the snippet's end.
    const fits = space > 0 && end - (space + 1) <= snippetLength - before;
    start = fits ? space + 1 : Math.max(0, at - before);
  }
  const cut = line.slice(start, start + snippetLength);
  return `${start > 0 ? '…' : ''}${cut}${start + snippetLength < line.length ? '…' : ''}`;
}

const clozeText = (text: string) => text.replace(/\{\{([^}]+)\}\}/g, '$1');

/** A note's text to show for a search: the first of its content and its cards to hold the query, or else all of its words, or else one. */
export function noteTextFound(note: ContentDocument, query: string): string {
  const terms = searchTerms(query);
  const body = plainText(typeof note.content === 'string' ? note.content : '');
  const cards = [note.flashcard?.front, note.flashcard?.back, typeof note.cloze?.text === 'string' ? clozeText(note.cloze.text) : undefined]
    .filter((text): text is string => typeof text === 'string')
    .map((text) => plainText(text));
  const texts = [body, ...cards].map((text) => ({ text, compared: searchText(flat(text)) }));
  const best =
    texts.find(({ compared }) => compared.includes(terms.phrase)) ??
    texts.find(({ compared }) => holdsWords(compared, terms)) ??
    texts.find(({ compared }) => terms.words.some((word) => compared.includes(word)));
  return best?.text ?? body;
}

const isNotDeleted = (userId: string, contentType: string) =>
  and(eq(content.userId, userId), eq(content.deleted, false), eq(content.contentType, contentType));

export type Found = { document: ContentDocument; archived: boolean };

type Matches<T> = { total: number; found: T[] };

/** The documents that match: the best match first, then active before archived, then the latest edited. */
function matches(db: Database, userId: string, contentType: string, condition: SQL, best: SQL[], limit?: number): Matches<Found> {
  const rows = db
    .select({ document: content.document, archived: content.archived, ...(limit === undefined ? {} : { total: sql<number>`count(*) over ()` }) })
    .from(content)
    .where(and(isNotDeleted(userId, contentType), condition))
    .orderBy(...best, asc(content.archived), desc(field('$.updatedAt')), asc(content.id))
    .limit(limit ?? noLimit)
    .all();
  return { total: rows[0]?.total ?? rows.length, found: rows.map(({ document, archived }) => ({ document, archived })) };
}

const noteText = [content.titleLower, content.contentLower, content.tagsLower];
const flashcardText = [content.frontLower, content.backLower];
const clozeColumn = [content.clozeLower];
const noteAndCards = [...noteText, ...flashcardText, ...clozeColumn];

const isActive = eq(content.archived, false);

/** A note matched on its cards only for the words the rest of it lacks: searchCards lists a card that holds every word. */
const besideItsCards = (terms: SearchTerms) =>
  or(
    columnsHoldWords(noteText, terms),
    terms.words.length > 1
      ? and(
          columnsHoldWords(noteAndCards, terms),
          sql`${columnsHoldWords(flashcardText, terms)} is not true`,
          sql`${columnsHoldWords(clozeColumn, terms)} is not true`,
        )
      : undefined,
  )!;

/**
 * The notes that hold every word of the query, best matches first. A note is matched on its tags and its markdown, without
 * the editor's escapes, and on its cards as `besideItsCards` says.
 */
export function searchNotes(db: Database, userId: string, query: string): ContentDocument[] {
  const terms = searchTerms(query);
  if (!terms.phrase) return allNotes(db, userId);
  const found = matches(db, userId, 'note', and(isActive, besideItsCards(terms))!, bestFirst(content.titleLower, noteText, terms));
  return found.found.map(({ document }) => document);
}

export type CardMatch = { note: ContentDocument; card: 'flashcard' | 'cloze' };

/** The flashcards and clozes that hold every word of the query, best matches first, each ranked by its own text. */
export function searchCards(db: Database, userId: string, query: string): CardMatch[] {
  const terms = searchTerms(query);
  if (!terms.phrase) return [];
  const text = (value: string | null) => searchText(value ?? '');
  return db
    .select({ note: content.document, front: content.frontLower, back: content.backLower, cloze: content.clozeLower })
    .from(content)
    .where(
      and(isNotDeleted(userId, 'note'), isActive, or(columnsHoldWords(flashcardText, terms), columnsHoldWords(clozeColumn, terms))),
    )
    .orderBy(desc(field('$.updatedAt')), asc(content.id))
    .all()
    .flatMap(({ note, front, back, cloze }) => [
      { note, card: 'flashcard' as const, rank: searchRank(text(front), text(back), terms) },
      { note, card: 'cloze' as const, rank: searchRank(text(cloze), '', terms) },
    ])
    .flatMap(({ rank, ...match }) => (rank === undefined ? [] : [{ match, rank }]))
    .sort((a, b) => b.rank - a.rank)
    .map(({ match }) => match);
}

const deckMatches = (db: Database, userId: string, terms: SearchTerms, limit?: number) =>
  matches(db, userId, 'deck', columnsHoldWords([content.titleLower], terms), bestFirst(content.titleLower, [content.titleLower], terms), limit);

const activeFirst = <T extends { archived: boolean }>(found: T[]) => [...found.filter((each) => !each.archived), ...found.filter((each) => each.archived)];

export type FoundPage = { id: string; title: string; path: string; text: string; archived: boolean };

export type FoundAll = { notes: Found[]; cards: CardMatch[]; decks: Found[]; pages: FoundPage[] };

/**
 * Everything that holds every word of the query, archived notes, decks and pages after the rest, with cards apart from
 * their notes. An archived note's cards can't be answered, so they find the note itself.
 */
export function findAll(db: Database, userId: string, query: string): FoundAll {
  const terms = searchTerms(query);
  if (!terms.phrase) return { notes: [], cards: [], decks: [], pages: [] };
  const inNote = or(and(isActive, besideItsCards(terms)), and(eq(content.archived, true), columnsHoldWords(noteAndCards, terms)))!;
  return {
    notes: activeFirst(matches(db, userId, 'note', inNote, bestFirst(content.titleLower, noteText, terms)).found),
    cards: searchCards(db, userId, query),
    decks: activeFirst(deckMatches(db, userId, terms).found),
    pages: activeFirst(pageMatches(db, userId, terms)),
  };
}

function noteHits(db: Database, userId: string, terms: SearchTerms, decks: Map<string, DeckInfo>): SearchGroup {
  const { total, found } = matches(
    db,
    userId,
    'note',
    columnsHoldWords(noteAndCards, terms),
    bestFirst(content.titleLower, noteAndCards, terms),
    shown.notes,
  );
  return {
    total,
    hits: found.map(({ document: note, archived }) => {
      const deck = typeof note.topicId === 'string' ? decks.get(note.topicId) : undefined;
      const tags = tagsFound(note.tags, [note.title, note.content, note.flashcard?.front, note.flashcard?.back, note.cloze?.text], terms.phrase);
      return {
        kind: 'note',
        id: note.id,
        title: titled(note.title, 'Untitled note'),
        context: deck?.title ?? '',
        snippet: snippetOf(noteTextFound(note, terms.phrase), terms.phrase),
        ...(tags.length > 0 ? { tags } : {}),
        ...(deck?.color ? { color: deck.color } : {}),
        archived,
      };
    }),
  };
}

type DeckInfo = { title: string; color?: string };

function deckInfo(db: Database, userId: string): Map<string, DeckInfo> {
  const rows = db
    .select({ id: content.id, title: field('$.title'), color: field('$.customization.color') })
    .from(content)
    .where(isNotDeleted(userId, 'deck'))
    .all();
  return new Map(
    rows.map((row) => [row.id, { title: titled(row.title, 'Untitled deck'), ...(typeof row.color === 'string' ? { color: row.color } : {}) }]),
  );
}

function deckHits(db: Database, userId: string, terms: SearchTerms, decks: Map<string, DeckInfo>): SearchGroup {
  const { total, found } = deckMatches(db, userId, terms, shown.decks);
  const paths = found.some(({ document }) => document.topicId) ? topicPaths(topics(db, userId)) : new Map<string, string[]>();
  return {
    total,
    hits: found.map(({ document: { id, topicId }, archived }) => {
      const deck = decks.get(id);
      return {
        kind: 'deck',
        id,
        title: deck?.title ?? 'Untitled deck',
        context: (topicId && paths.get(topicId)?.join(' › ')) || '',
        snippet: '',
        ...(deck?.color ? { color: deck.color } : {}),
        archived,
      };
    }),
  };
}

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** The text of a page v1 stored as HTML. A worker has no DOM to parse it with. */
function htmlText(html: string): string {
  return html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/(p|h[1-6]|li|blockquote|pre|div)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, name: string) => {
      if (name[0] !== '#') return entities[name.toLowerCase()] ?? entity;
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    });
}

function pageText(pageContent: unknown): string {
  if (typeof pageContent === 'string') return htmlText(pageContent);
  try {
    return pagePlainText(pageContentText(pageContent));
  } catch {
    return '';
  }
}

// Every write in any tab reads search again, so each page's text is worked out again only once it changes.
type PageText = { updatedAt: unknown; text: string; compared: string };
const pageTextsByDatabase = new WeakMap<Database, Map<string, PageText>>();

/** The text of each page, kept for the pages listed and no others. */
function textsOf(db: Database, userId: string, pages: { id: string; updatedAt: unknown }[]): Map<string, PageText> {
  let pageTexts = pageTextsByDatabase.get(db);
  if (!pageTexts) pageTextsByDatabase.set(db, (pageTexts = new Map()));
  const key = (id: string) => `${userId}/${id}`;
  const listed = new Set(pages.map((page) => key(page.id)));
  for (const kept of pageTexts.keys()) if (kept.startsWith(`${userId}/`) && !listed.has(kept)) pageTexts.delete(kept);
  const stale = pages.filter((page) => pageTexts.get(key(page.id))?.updatedAt !== page.updatedAt).map((page) => page.id);
  for (let i = 0; i < stale.length; i += 500) {
    const rows = db
      .select({ id: content.id, document: content.document })
      .from(content)
      .where(and(eq(content.userId, userId), inArray(content.id, stale.slice(i, i + 500))))
      .all();
    for (const { id, document: page } of rows) {
      const text = pageText(page.content);
      pageTexts.set(key(id), { updatedAt: page.updatedAt, text, compared: searchText(text) });
    }
  }
  return new Map(pages.map((page) => [page.id, pageTexts.get(key(page.id)) ?? { updatedAt: page.updatedAt, text: '', compared: '' }]));
}

type PageRow = { id: string; title: unknown; parentId: unknown; archived: boolean; updatedAt: unknown };

// Pages whose parents form a loop stop at the first page seen twice.
function parentPath(byId: Map<string, PageRow>, page: PageRow): string {
  const titles: string[] = [];
  const seen = new Set([page.id]);
  for (let parent = byId.get(page.parentId as string); parent && !seen.has(parent.id); parent = byId.get(parent.parentId as string)) {
    titles.unshift(titled(parent.title, 'Untitled page'));
    seen.add(parent.id);
  }
  return titles.join(' › ');
}

const updated = (value: unknown) => (typeof value === 'number' ? value : 0);

function pageMatches(db: Database, userId: string, terms: SearchTerms): FoundPage[] {
  const rows: PageRow[] = db
    .select({
      id: content.id,
      title: field('$.title'),
      parentId: field('$.parentId'),
      archived: content.archived,
      updatedAt: field('$.updatedAt'),
    })
    .from(content)
    .where(isNotDeleted(userId, 'page'))
    .all();
  const texts = textsOf(db, userId, rows);
  const found = rows
    .flatMap((page) => {
      const title = typeof page.title === 'string' ? searchText(page.title) : '';
      const rank = searchRank(title, texts.get(page.id)!.compared, terms);
      return rank === undefined ? [] : [{ ...page, rank }];
    })
    .sort(
      (a, b) =>
        b.rank - a.rank ||
        Number(a.archived) - Number(b.archived) ||
        updated(b.updatedAt) - updated(a.updatedAt) ||
        (a.id < b.id ? -1 : 1),
    );
  const byId = new Map(rows.map((page) => [page.id, page]));
  return found.map((page) => ({
    id: page.id,
    title: titled(page.title, 'Untitled page'),
    path: parentPath(byId, page),
    text: texts.get(page.id)!.text,
    archived: page.archived,
  }));
}

function pageHits(db: Database, userId: string, terms: SearchTerms): SearchGroup {
  const found = pageMatches(db, userId, terms);
  return {
    total: found.length,
    hits: found.slice(0, shown.pages).map(({ id, title, path, text, archived }) => ({
      kind: 'page',
      id,
      title,
      context: path,
      snippet: snippetOf(text, terms.phrase),
      archived,
    })),
  };
}

const none: SearchGroup = { total: 0, hits: [] };

/**
 * The notes, decks and pages, archived ones too, that hold every word of the query, best matches first, as much of
 * each as v2's dialog shows. A note matches on its markdown, tags and cards, and a page on its text.
 */
export function search(db: Database, userId: string, query: string): SearchResults {
  const terms = searchTerms(query);
  if (!terms.phrase) return { query, notes: none, decks: none, pages: none };
  const decks = deckInfo(db, userId);
  return {
    query,
    notes: noteHits(db, userId, terms, decks),
    decks: deckHits(db, userId, terms, decks),
    pages: pageHits(db, userId, terms),
  };
}
