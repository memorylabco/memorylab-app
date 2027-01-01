import { stripNoteLinks, type ContentDocument } from '@memorylab/core';

import { lengthWarning } from '../answerLimit';
import type { AgentContext } from '../context';
import { ownDocument } from '../context';
import { pageContentText, pagePlainText, searchRank, searchTerms, searchText } from '@memorylab/core';
import { boolean, defineTool, string, strings } from './define';
import { holdingSome, subjectWords, wordsIn } from './looseSearch';

const SEARCH_LIMIT = 5;

const PREVIEW_LENGTH = 500;

/** The start of a note's text, saying so when the note goes on. */
function preview(doc: ContentDocument): { content: string; cut?: string } {
  const content = stripNoteLinks(String(doc.content ?? ''));
  if (content.length <= PREVIEW_LENGTH) return { content };
  return { content: content.slice(0, PREVIEW_LENGTH), cut: 'Only the start of the note. get_notes_by_id gives it whole.' };
}

const includeContent = boolean('Include note content — set true when text is needed (e.g. quiz, summarisation)');

/**
 * The tools that look through the user's content. With `topicsOnRequest`, get_decks gives each deck's topic only when
 * asked: beside a deck such as "How Memory Works", the topic "Science" has the model file all of science there.
 */
export function readTools(context: AgentContext, { topicsOnRequest = false } = {}) {
  const { storage } = context;
  const user = () => context.userId() ?? '';

  const searchNotes = defineTool<{
    query?: string;
    tags?: string[];
    excludeTags?: string[];
    limit?: number;
    archived?: boolean;
    includeContent?: boolean;
  }>(
    'search_notes',
    "Search the user's notes by keyword, tags, or both. " +
      'Use when the user asks to find notes by topic, content, or tags without a specific scope. ' +
      'When no note holds every word of the query, the result says so and gives the notes that hold some of them, best first: ' +
      'read those before telling the user they have no notes on something. ' +
      'Omit query to match all notes (useful for tag-only lookups). ' +
      'Not for listing — use get_notes_by_topic or get_notes_by_deck to list all notes in a scope.',
    {
      type: 'object',
      properties: {
        query: string(
          'The subject to search for in note titles and content, in as few words as name it, not the user\'s whole question: ' +
            '"spacing" for "which of my notes explain why spacing works?" — omit to match all notes',
        ),
        tags: strings('Filter to notes that have all of these tags'),
        excludeTags: strings('Exclude notes that have any of these tags'),
        limit: { type: 'integer', description: `Max results to return (default ${SEARCH_LIMIT})` },
        archived: boolean('Set to true to search archived notes instead of active notes'),
        includeContent: boolean('Include note content in results (default true)'),
      },
      required: [],
    },
    async ({ query, tags, excludeTags, limit = SEARCH_LIMIT, archived = false, includeContent = true }) => {
      const notes = await storage.read(archived ? 'archivedNotes' : 'allNotes', user());
      const tagsOf = (doc: ContentDocument) => (doc.tags ?? []) as string[];
      const filtered = notes
        .filter((doc) => !tags?.length || tags.every((tag) => tagsOf(doc).includes(tag)))
        .filter((doc) => !excludeTags?.length || !excludeTags.some((tag) => tagsOf(doc).includes(tag)));

      const entry = (doc: ContentDocument) => ({
        id: doc.id,
        title: doc.title,
        deckId: doc.topicId ?? null,
        ...(includeContent ? preview(doc) : {}),
      });

      const terms = searchTerms(query ?? '');
      const compared = (value: unknown) => searchText(String(value ?? ''));
      const ranked = terms.phrase
        ? filtered
            .flatMap((doc) => {
              const rank = searchRank(compared(doc.title), compared(doc.content), terms);
              return rank === undefined ? [] : [{ doc, rank }];
            })
            .sort((a, b) => b.rank - a.rank)
            .map(({ doc }) => doc)
        : filtered;
      if (!terms.phrase) return ranked.length ? JSON.stringify(ranked.slice(0, limit).map(entry)) : 'No matching notes found.';

      const searched = (doc: ContentDocument) => ({ title: compared(doc.title), text: compared(`${doc.content ?? ''}\n${tagsOf(doc).join('\n')}`) });
      if (ranked.length) {
        const found = new Set(ranked);
        const all = wordsIn(compared(query));
        const others = holdingSome(filtered.filter((doc) => !found.has(doc)), all, searched);
        const otherForms = others.filter(({ holds }) => holds.length === all.length).map(({ note }) => note);
        return JSON.stringify([...ranked, ...otherForms].slice(0, limit).map(entry));
      }
      const words = subjectWords(query!);
      const some = holdingSome(filtered, words, searched);
      const quoted = words.map((word) => `"${word}"`).join(', ');
      if (!some.length) return `No matching notes found: no note holds any of ${quoted}. The user's notes may use other words for it.`;
      return JSON.stringify({
        note: 'No note holds every word of the query. These hold some of them, best first. Tell the user of those that are on what they asked.',
        results: some.slice(0, limit).map(({ note, holds }) => ({ ...entry(note), holds })),
      });
    },
  );

  const getTopics = defineTool<Record<string, never>>(
    'get_topics',
    "Get all topics in the user's knowledge base. " +
      'Returns id, title, and description for each topic. ' +
      'Use this to find a topic by name or understand what subjects exist. ' +
      'To find a deck, use get_decks: a deck can be in no topic.',
    { type: 'object', properties: {} },
    async () => {
      const topics = await storage.read('topics', user());
      if (!topics.length) return 'No topics found.';
      return JSON.stringify(topics.map((doc) => ({ id: doc.id, title: doc.title, description: doc.description ?? null })));
    },
  );

  // Never one topic's decks alone: given those, the model takes a deck in another topic, or in none, as not there.
  const getDecks = defineTool<{ withTopics?: boolean }>(
    'get_decks',
    topicsOnRequest
      ? "List every deck in the user's knowledge base. Use this to find a deck by name before filing or moving notes. " +
          "Set withTopics to true only to see the topic each is in, as for a topic's decks. A deck can be in no topic."
      : "List every deck in the user's knowledge base, with the topic each is in. A deck can be in no topic. " +
          "Use this to find a deck by name before filing or moving notes, or to see a topic's decks.",
    {
      type: 'object',
      properties: topicsOnRequest ? { withTopics: boolean('Whether to give the topic each deck is in (default false)') } : {},
    },
    async ({ withTopics = !topicsOnRequest }) => {
      const found = [...(await storage.read('decks', user())), ...(await storage.read('archivedDecks', user()))];
      if (!found.length) return 'No decks found.';
      const topics = new Map((await storage.read('topics', user())).map((topic) => [topic.id, topic.title]));
      return JSON.stringify(
        found.map((doc) => {
          const topicId = topics.has(doc.topicId) ? doc.topicId : null;
          return {
            id: doc.id,
            title: doc.title,
            description: doc.description ?? null,
            ...(withTopics ? { topicId, topic: topicId === null ? null : topics.get(topicId) } : {}),
            ...(doc.isArchived === true ? { archived: true } : {}),
          };
        }),
      );
    },
  );

  const getPages = defineTool<{ topicId?: string; includeContent?: boolean }>(
    'get_pages',
    "List pages in the user's knowledge base. " +
      "Pass topicId to scope to a specific topic's pages. " +
      'Set includeContent: true when you need page text (e.g. for summarisation). ' +
      'Without includeContent, returns only id, title, and topicId.',
    {
      type: 'object',
      properties: {
        topicId: string("Filter to pages belonging to this topic id"),
        includeContent: boolean('Include extracted page text — set true when you need to read or summarise the page'),
      },
    },
    async ({ topicId, includeContent: withContent }) => {
      const found = (await storage.read('pages', user())).filter((doc) => !topicId || doc.topicId === topicId);
      if (!found.length) return 'No pages found.';
      return JSON.stringify(
        found.map((doc) => ({
          id: doc.id,
          title: doc.title,
          topicId: doc.topicId ?? null,
          ...(withContent ? { content: pagePlainText(pageContentText(doc.content)) } : {}),
        })),
      );
    },
  );

  const noteEntries = (notes: ContentDocument[], withContent?: boolean) =>
    JSON.stringify(
      notes.map((doc) => ({
        id: doc.id,
        title: doc.title,
        deckId: doc.topicId,
        ...(withContent ? preview(doc) : {}),
      })),
    );

  const getNotesByTopic = defineTool<{ topicId: string; includeContent?: boolean }>(
    'get_notes_by_topic',
    'Get all notes across all decks in a topic. ' +
      'Use for topic-level queries: counting notes, quizzing on a full topic, or summarising a subject area. ' +
      'Set includeContent: true when note text is needed.',
    { type: 'object', properties: { topicId: string('Topic id'), includeContent }, required: ['topicId'] },
    async ({ topicId, includeContent: withContent }) => {
      const decks = await storage.read('decksByTopic', user(), topicId);
      const notes = (await Promise.all(decks.map((deck) => storage.read('notesByDeck', user(), deck.id)))).flat();
      return notes.length ? noteEntries(notes, withContent) : 'No notes found.';
    },
  );

  const getNotesByDeck = defineTool<{ deckId: string; includeContent?: boolean }>(
    'get_notes_by_deck',
    'Get all notes in a specific deck. ' +
      'Use when you have a deck id and need its notes for listing, counting, or quizzing. ' +
      'Set includeContent: true when note text is needed.',
    { type: 'object', properties: { deckId: string('Deck id'), includeContent }, required: ['deckId'] },
    async ({ deckId, includeContent: withContent }) => {
      const notes = await storage.read('notesByDeck', user(), deckId);
      return notes.length ? noteEntries(notes, withContent) : 'No notes found.';
    },
  );

  const getNoteById = defineTool<{ noteId: string }>(
    'get_notes_by_id',
    'Get a single note by its id. Returns full content. ' +
      'Use when you have a note id from a mention or search result and need to read its content.',
    { type: 'object', properties: { noteId: string('Note id') }, required: ['noteId'] },
    async ({ noteId }) => {
      const doc = await ownDocument(context, noteId, 'note');
      if (!doc) return `Note not found: id="${noteId}"`;
      const warning = lengthWarning(doc.content);
      return JSON.stringify({ id: doc.id, title: doc.title, deckId: doc.topicId, content: doc.content, ...(warning ? { note: warning } : {}) });
    },
  );

  const getTags = defineTool<Record<string, never>>(
    'get_tags',
    "Get all tag strings currently used across the user's notes. Tags are plain strings — use existing ones where appropriate rather than creating new variants.",
    { type: 'object', properties: {} },
    async () => {
      const notes = await storage.read('allNotes', user());
      const tags = [...new Set(notes.flatMap((doc) => (doc.tags ?? []) as string[]))];
      return tags.length ? JSON.stringify(tags) : 'No tags found.';
    },
  );

  return [searchNotes, getTopics, getDecks, getPages, getNotesByTopic, getNotesByDeck, getNoteById, getTags];
}
