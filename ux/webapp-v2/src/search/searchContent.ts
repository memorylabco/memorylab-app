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
  type ContentDocument,
  type SearchTerms,
} from '@memorylab/core';
import { bestFirst, columnsHoldWords, topics, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { and, asc, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';

import { topicPaths } from '../frame/topicPaths';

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

// Enough to fill the dialog; the counts say how many more there are.
const shown = { notes: 20, decks: 5, pages: 10 };

const snippetLength = 160;
// A match ending this far in is in view without cutting the start.
const inView = 80;
const before = 30;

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

/** The text of a note to show: the first of its content and its cards to hold the query, or else all of its words, or else one. */
function noteSnippet(note: ContentDocument, terms: SearchTerms): string {
  const body = plainText(typeof note.content === 'string' ? note.content : '');
  const cards = [note.flashcard?.front, note.flashcard?.back, typeof note.cloze?.text === 'string' ? clozeText(note.cloze.text) : undefined]
    .filter((text): text is string => typeof text === 'string')
    .map((text) => plainText(text));
  const texts = [body, ...cards].map((text) => ({ text, compared: searchText(flat(text)) }));
  const best =
    texts.find(({ compared }) => compared.includes(terms.phrase)) ??
    texts.find(({ compared }) => holdsWords(compared, terms)) ??
    texts.find(({ compared }) => terms.words.some((word) => compared.includes(word)));
  return snippetOf(best?.text ?? body, terms.phrase);
}

const isNotDeleted = (userId: string, contentType: string) =>
  and(eq(content.userId, userId), eq(content.deleted, false), eq(content.contentType, contentType));

// The best match first, then active before archived, then the latest edited.
const ranked = (best: SQL[]) => [...best, asc(content.archived), desc(field('$.updatedAt')), asc(content.id)];

const noteColumns = [content.titleLower, content.contentLower, content.frontLower, content.backLower, content.clozeLower, content.tagsLower];

function searchNotes(db: Database, userId: string, terms: SearchTerms, decks: Map<string, DeckInfo>): SearchGroup {
  const rows = db
    .select({ document: content.document, archived: content.archived, total: sql<number>`count(*) over ()` })
    .from(content)
    .where(and(isNotDeleted(userId, 'note'), columnsHoldWords(noteColumns, terms)))
    .orderBy(...ranked(bestFirst(content.titleLower, noteColumns, terms)))
    .limit(shown.notes)
    .all();
  return {
    total: rows[0]?.total ?? 0,
    hits: rows.map(({ document: note, archived }) => {
      const deck = typeof note.topicId === 'string' ? decks.get(note.topicId) : undefined;
      const tags = tagsFound(note.tags, [note.title, note.content, note.flashcard?.front, note.flashcard?.back, note.cloze?.text], terms.phrase);
      return {
        kind: 'note',
        id: note.id,
        title: titled(note.title, 'Untitled note'),
        context: deck?.title ?? '',
        snippet: noteSnippet(note, terms),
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

function searchDecks(db: Database, userId: string, terms: SearchTerms, decks: Map<string, DeckInfo>): SearchGroup {
  const title = [content.titleLower];
  const rows = db
    .select({ id: content.id, topicId: content.topicId, archived: content.archived, total: sql<number>`count(*) over ()` })
    .from(content)
    .where(and(isNotDeleted(userId, 'deck'), columnsHoldWords(title, terms)))
    .orderBy(...ranked(bestFirst(content.titleLower, title, terms)))
    .limit(shown.decks)
    .all();
  const paths = rows.some((row) => row.topicId) ? topicPaths(topics(db, userId)) : new Map<string, string[]>();
  return {
    total: rows[0]?.total ?? 0,
    hits: rows.map((row) => {
      const deck = decks.get(row.id);
      return {
        kind: 'deck',
        id: row.id,
        title: deck?.title ?? 'Untitled deck',
        context: (row.topicId && paths.get(row.topicId)?.join(' › ')) || '',
        snippet: '',
        ...(deck?.color ? { color: deck.color } : {}),
        archived: row.archived,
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

function searchPages(db: Database, userId: string, terms: SearchTerms): SearchGroup {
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
  const matches = rows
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
  return {
    total: matches.length,
    hits: matches.slice(0, shown.pages).map((page) => ({
      kind: 'page',
      id: page.id,
      title: titled(page.title, 'Untitled page'),
      context: parentPath(byId, page),
      snippet: snippetOf(texts.get(page.id)!.text, terms.phrase),
      archived: page.archived,
    })),
  };
}

const none: SearchGroup = { total: 0, hits: [] };

/**
 * The notes, decks and pages, archived ones too, that hold every word of the query, best matches first, as much of
 * each as the dialog shows. A note matches on its markdown and tags, as storage's search does, and a page on its text.
 */
export function search(db: Database, userId: string, query: string): SearchResults {
  const terms = searchTerms(query);
  if (!terms.phrase) return { query, notes: none, decks: none, pages: none };
  const decks = deckInfo(db, userId);
  return {
    query,
    notes: searchNotes(db, userId, terms, decks),
    decks: searchDecks(db, userId, terms, decks),
    pages: searchPages(db, userId, terms),
  };
}
