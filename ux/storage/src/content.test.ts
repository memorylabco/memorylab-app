import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import migrations from '../drizzle/migrations';
import type { Database } from './database';
import { migrate } from './migrate';
import { openDatabase, openDriver } from './test/nodeDatabase';
import {
  allNotes,
  archivedDecks,
  archivedNotes,
  createDocument,
  decks,
  decksByTopic,
  deleteDocument,
  documentsToPush,
  dueNotes,
  getDocument,
  noteProgress,
  notesByDeck,
  notesWithIds,
  pages,
  replaceDocument,
  storePull,
  tags,
  topics,
  updateDocument,
} from './content';
import { findAll, noteTextFound, searchCards, searchNotes } from './searchEverything';

const searchDecks = (from: Database, userId: string, query: string) => findAll(from, userId, query).decks.map(({ document }) => document);

const alice = 'alice';
const bob = 'bob';

let db: Database;
let opened = 0;

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date('2026-03-01T09:00:00.000Z') });
  db = await openDatabase(`content-${++opened}.db`);
});

afterEach(() => {
  vi.useRealTimers();
});

const ids = (docs: { id: string }[]) => docs.map((doc) => doc.id).sort();

function note(userId: string, id: string, fields: Record<string, unknown> = {}) {
  return createDocument(db, { id, userId, contentType: 'note', title: id, content: '', ...fields });
}

test('a new database holds no documents', () => {
  expect(allNotes(db, alice)).toEqual([]);
  expect(decks(db, alice)).toEqual([]);
  expect(topics(db, alice)).toEqual([]);
});

test('opening a database again keeps what it holds', async () => {
  const first = await openDatabase('reopened.db');
  createDocument(first, { id: 'n1', userId: alice, contentType: 'note', title: 'Kept' });

  const second = await openDatabase('reopened.db');

  expect(getDocument(second, alice, 'n1')?.title).toBe('Kept');
});

test('a document comes back with every field it was written with, including ones the phone does not know', () => {
  const written = {
    id: 'n1',
    userId: alice,
    contentType: 'note',
    title: 'Mitochondria',
    content: '**Powerhouse** of the cell',
    serverEtag: '"0a00"',
    flashcard: { front: 'What makes ATP?', back: 'Mitochondria', hint: 'organelle' },
    cloze: { text: '{{c1::Mitochondria}} make ATP', answers: ['Mitochondria'] },
    reviewData: { nextReviewDate: '2026-03-02T00:00:00.000Z', interval: 1, futureField: [1, { a: null }] },
    fieldFromANewerWebApp: { nested: true },
  };

  createDocument(db, written);
  updateDocument(db, alice, 'n1', { title: 'Mitochondria!' });

  expect(getDocument(db, alice, 'n1')).toEqual({
    ...written,
    title: 'Mitochondria!',
    createdAt: Date.parse('2026-03-01T09:00:00.000Z'),
    updatedAt: Date.parse('2026-03-01T09:00:00.000Z'),
    _deleted: false,
  });
});

test('creating a document sets createdAt and updatedAt to now and marks it for the next push', () => {
  const created = note(alice, 'n1');

  expect(created.createdAt).toBe(Date.parse('2026-03-01T09:00:00.000Z'));
  expect(created.updatedAt).toBe(Date.parse('2026-03-01T09:00:00.000Z'));
  expect(ids(documentsToPush(db, alice))).toEqual(['n1']);
});

test('updating a document sets updatedAt to now, keeps createdAt and marks it for the next push', () => {
  note(alice, 'n1');
  vi.setSystemTime(new Date('2026-03-05T10:00:00.000Z'));

  const updated = updateDocument(db, alice, 'n1', { content: 'new', createdAt: 0, updatedAt: 1 });

  expect(updated.updatedAt).toBe(Date.parse('2026-03-05T10:00:00.000Z'));
  expect(updated.createdAt).toBe(Date.parse('2026-03-01T09:00:00.000Z'));
  expect(getDocument(db, alice, 'n1')?.content).toBe('new');
  expect(documentsToPush(db, alice)).toEqual([updated]);
});

// A copy of a guest's note, kept in another store along with the ETag that store last saw.
const keptCopy = {
  id: 'n1',
  userId: 'guest',
  contentType: 'note',
  title: 'Kept',
  content: '',
  createdAt: 5,
  updatedAt: 7,
  _deleted: false,
  serverEtag: '"old"',
};

test('replacing a document with a copy kept elsewhere stores only the copy\'s fields, with the held copy\'s ETag, for the next push', () => {
  const held = { ...keptCopy, userId: alice, title: 'Old', flashcard: { front: 'Q', back: 'A' }, updatedAt: 6, serverEtag: '"new"' };
  storePull(db, alice, [held], { token: 't1' });
  vi.setSystemTime(new Date('2026-03-05T10:00:00.000Z'));

  const replaced = replaceDocument(db, alice, keptCopy);

  expect(getDocument(db, alice, 'n1')).toEqual({
    id: 'n1',
    userId: alice,
    contentType: 'note',
    title: 'Kept',
    content: '',
    createdAt: 5,
    updatedAt: Date.parse('2026-03-05T10:00:00.000Z'),
    _deleted: false,
    serverEtag: '"new"',
  });
  expect(documentsToPush(db, alice)).toEqual([replaced]);
});

test('replacing a document this phone doesn\'t hold creates it as made when the copy was, without the copy\'s ETag', () => {
  replaceDocument(db, alice, keptCopy);

  expect(getDocument(db, alice, 'n1')).toEqual({
    id: 'n1',
    userId: alice,
    contentType: 'note',
    title: 'Kept',
    content: '',
    createdAt: 5,
    updatedAt: Date.parse('2026-03-01T09:00:00.000Z'),
    _deleted: false,
  });
  expect(ids(documentsToPush(db, alice))).toEqual(['n1']);
});

test('deleting a document marks it deleted for the next push and hides it from every query', () => {
  note(alice, 'n1', { topicId: 'd1', reviewData: { nextReviewDate: '2026-02-01T00:00:00.000Z' } });
  createDocument(db, { id: 'd1', userId: alice, contentType: 'deck', title: 'Deck', topicId: 't1' });
  createDocument(db, { id: 't1', userId: alice, contentType: 'topic', title: 'Topic' });
  vi.setSystemTime(new Date('2026-03-05T10:00:00.000Z'));

  deleteDocument(db, alice, 'n1');
  deleteDocument(db, alice, 'd1');
  deleteDocument(db, alice, 't1');

  expect(allNotes(db, alice)).toEqual([]);
  expect(notesByDeck(db, alice, 'd1')).toEqual([]);
  expect(dueNotes(db, alice)).toEqual([]);
  expect(searchNotes(db, alice, 'n1')).toEqual([]);
  expect(decks(db, alice)).toEqual([]);
  expect(decksByTopic(db, alice, 't1')).toEqual([]);
  expect(topics(db, alice)).toEqual([]);
  expect(getDocument(db, alice, 'n1')).toBeUndefined();
  const pushed = documentsToPush(db, alice).find((doc) => doc.id === 'n1');
  expect(pushed).toMatchObject({ _deleted: true, updatedAt: Date.parse('2026-03-05T10:00:00.000Z') });
});

test('archived notes are left out of the note lists, as on the web', () => {
  note(alice, 'kept', { topicId: 'd1', reviewData: { nextReviewDate: '2026-02-01T00:00:00.000Z' } });
  note(alice, 'archived', {
    topicId: 'd1',
    isArchived: true,
    reviewData: { nextReviewDate: '2026-02-01T00:00:00.000Z' },
  });

  expect(ids(allNotes(db, alice))).toEqual(['kept']);
  expect(ids(notesByDeck(db, alice, 'd1'))).toEqual(['kept']);
  expect(ids(dueNotes(db, alice))).toEqual(['kept']);
  expect(ids(searchNotes(db, alice, 'e'))).toEqual(['kept']);
});

test('archived notes are listed on their own, without deleted notes or archived decks', () => {
  note(alice, 'kept');
  note(alice, 'archived', { isArchived: true });
  note(alice, 'gone', { isArchived: true });
  deleteDocument(db, alice, 'gone');
  createDocument(db, { id: 'd1', userId: alice, contentType: 'deck', title: 'Deck', isArchived: true });
  note(bob, 'theirs', { isArchived: true });

  expect(ids(archivedNotes(db, alice))).toEqual(['archived']);

  updateDocument(db, alice, 'archived', { isArchived: false });

  expect(archivedNotes(db, alice)).toEqual([]);
});

test('pages are the user\'s pages, without archived or deleted ones', () => {
  createDocument(db, { id: 'p1', userId: alice, contentType: 'page', title: 'Kept' });
  createDocument(db, { id: 'p2', userId: alice, contentType: 'page', title: 'Archived', isArchived: true });
  createDocument(db, { id: 'p3', userId: alice, contentType: 'page', title: 'Gone' });
  deleteDocument(db, alice, 'p3');
  createDocument(db, { id: 'p4', userId: bob, contentType: 'page', title: 'Theirs' });
  note(alice, 'n1');

  expect(ids(pages(db, alice))).toEqual(['p1']);
});

test('all notes includes notes with no deck and leaves out decks and topics', () => {
  note(alice, 'in-deck', { topicId: 'd1' });
  note(alice, 'no-deck');
  createDocument(db, { id: 'd1', userId: alice, contentType: 'deck', title: 'Deck' });
  createDocument(db, { id: 't1', userId: alice, contentType: 'topic', title: 'Topic' });

  expect(ids(allNotes(db, alice))).toEqual(['in-deck', 'no-deck']);
});

test("note progress is when each of all notes' notes was made, how often it was revised and when it is next due", () => {
  const nextReviewDate = '2026-03-20T09:00:00.000Z';
  note(alice, 'revised', { topicId: 'd1', reviewData: { repetitions: 3, nextReviewDate, interval: 4 } });
  note(alice, 'new');
  note(alice, 'archived', { isArchived: true });
  note(alice, 'deleted');
  deleteDocument(db, alice, 'deleted');
  note(bob, 'theirs');
  createDocument(db, { id: 'd1', userId: alice, contentType: 'deck', title: 'Deck' });

  const createdAt = Date.now();
  const progress = noteProgress(db, alice);

  expect(progress).toHaveLength(2);
  expect(progress).toContainEqual({ createdAt, reviewData: { repetitions: 3, nextReviewDate } });
  expect(progress).toContainEqual({ createdAt, reviewData: { repetitions: null, nextReviewDate: null } });
});

test('all notes and an empty search leave out review days', () => {
  note(alice, 'n1');
  createDocument(db, { id: 'reviewDay-alice-2026-03-01', userId: alice, contentType: 'reviewDay', date: '2026-03-01' });

  expect(ids(allNotes(db, alice))).toEqual(['n1']);
  expect(ids(searchNotes(db, alice, ''))).toEqual(['n1']);
});

test("notes with ids returns the user's notes among the ids, without archived or deleted ones, decks or another user's", () => {
  note(alice, 'kept');
  note(alice, 'not-asked');
  note(alice, 'archived', { isArchived: true });
  note(alice, 'deleted');
  deleteDocument(db, alice, 'deleted');
  createDocument(db, { id: 'd1', userId: alice, contentType: 'deck', title: 'Deck' });
  note(bob, 'bobs');

  expect(ids(notesWithIds(db, alice, ['kept', 'archived', 'deleted', 'd1', 'bobs', 'missing']))).toEqual(['kept']);
  expect(notesWithIds(db, alice, [])).toEqual([]);
});

test('notes by deck returns the notes whose topicId is the deck', () => {
  note(alice, 'a', { topicId: 'd1' });
  note(alice, 'b', { topicId: 'd2' });
  note(alice, 'c');

  expect(ids(notesByDeck(db, alice, 'd1'))).toEqual(['a']);
});

test('moving a note to another deck moves it between the deck lists', () => {
  note(alice, 'a', { topicId: 'd1' });

  updateDocument(db, alice, 'a', { topicId: 'd2' });

  expect(notesByDeck(db, alice, 'd1')).toEqual([]);
  expect(ids(notesByDeck(db, alice, 'd2'))).toEqual(['a']);
});

test('due notes are those whose next review is now or earlier', () => {
  note(alice, 'past', { reviewData: { nextReviewDate: '2026-02-28T09:00:00.000Z' } });
  note(alice, 'now', { reviewData: { nextReviewDate: '2026-03-01T09:00:00.000Z' } });
  note(alice, 'future', { reviewData: { nextReviewDate: '2026-03-01T09:00:00.001Z' } });
  note(alice, 'never-scheduled');

  expect(ids(dueNotes(db, alice))).toEqual(['now', 'past']);

  vi.setSystemTime(new Date('2026-03-02T00:00:00.000Z'));
  expect(ids(dueNotes(db, alice))).toEqual(['future', 'now', 'past']);
});

test('a review that moves the next review date takes the note out of due notes', () => {
  note(alice, 'n1', { reviewData: { nextReviewDate: '2026-02-28T09:00:00.000Z', interval: 1 } });

  updateDocument(db, alice, 'n1', { reviewData: { nextReviewDate: '2026-03-04T09:00:00.000Z', interval: 3 } });

  expect(dueNotes(db, alice)).toEqual([]);
});

test('a note in an archived deck is not due until the deck is unarchived, and stays in the note lists', () => {
  const due = { reviewData: { nextReviewDate: '2026-02-01T00:00:00.000Z' } };
  createDocument(db, { id: 'paused', userId: alice, contentType: 'deck', title: 'Paused', isArchived: true });
  createDocument(db, { id: 'active', userId: alice, contentType: 'deck', title: 'Active' });
  note(alice, 'in-paused', { topicId: 'paused', ...due });
  note(alice, 'in-active', { topicId: 'active', ...due });
  note(alice, 'no-deck', due);

  expect(ids(dueNotes(db, alice))).toEqual(['in-active', 'no-deck']);
  expect(ids(allNotes(db, alice))).toEqual(['in-active', 'in-paused', 'no-deck']);
  expect(ids(notesByDeck(db, alice, 'paused'))).toEqual(['in-paused']);
  expect(ids(searchNotes(db, alice, 'in-'))).toEqual(['in-active', 'in-paused']);

  updateDocument(db, alice, 'paused', { isArchived: false });

  expect(ids(dueNotes(db, alice))).toEqual(['in-active', 'in-paused', 'no-deck']);
});

test("another user's archived deck, or a deleted one, pauses no note", () => {
  const due = { reviewData: { nextReviewDate: '2026-02-01T00:00:00.000Z' } };
  createDocument(db, { id: 'd1', userId: bob, contentType: 'deck', title: 'Bob’s', isArchived: true });
  createDocument(db, { id: 'd2', userId: alice, contentType: 'deck', title: 'Gone', isArchived: true });
  deleteDocument(db, alice, 'd2');
  note(alice, 'n1', { topicId: 'd1', ...due });
  note(alice, 'n2', { topicId: 'd2', ...due });

  expect(ids(dueNotes(db, alice))).toEqual(['n1', 'n2']);
});

test('archived decks are left out of the deck list, listed on their own, and found after the rest', () => {
  createDocument(db, { id: 'd1', userId: alice, contentType: 'deck', title: 'Cells' });
  createDocument(db, { id: 'd2', userId: alice, contentType: 'deck', title: 'Cell walls', isArchived: true });
  createDocument(db, { id: 'd3', userId: bob, contentType: 'deck', title: 'Cell cycle', isArchived: true });

  expect(ids(decks(db, alice))).toEqual(['d1']);
  expect(ids(archivedDecks(db, alice))).toEqual(['d2']);
  expect(findAll(db, alice, 'cell').decks.map(({ document, archived }) => [document.id, archived])).toEqual([
    ['d1', false],
    ['d2', true],
  ]);

  updateDocument(db, alice, 'd2', { isArchived: false });

  expect(ids(decks(db, alice))).toEqual(['d1', 'd2']);
  expect(archivedDecks(db, alice)).toEqual([]);
});

test('a review day is in neither the deck list nor the archived decks', () => {
  createDocument(db, { id: 'reviewDay-alice-2026-03-01', userId: alice, contentType: 'reviewDay', date: '2026-03-01' });
  createDocument(db, { id: 'd1', userId: alice, contentType: 'deck', title: 'Paused', isArchived: true });

  expect(decks(db, alice)).toEqual([]);
  expect(ids(archivedDecks(db, alice))).toEqual(['d1']);
});

test('decks by topic returns the decks whose topicId is the topic', () => {
  createDocument(db, { id: 'd1', userId: alice, contentType: 'deck', title: 'One', topicId: 't1' });
  createDocument(db, { id: 'd2', userId: alice, contentType: 'deck', title: 'Two', topicId: 't2' });
  createDocument(db, { id: 'd3', userId: alice, contentType: 'deck', title: 'Three' });
  note(alice, 'n1', { topicId: 't1' });

  expect(ids(decksByTopic(db, alice, 't1'))).toEqual(['d1']);
  expect(ids(decks(db, alice))).toEqual(['d1', 'd2', 'd3']);
});

test('search finds notes by title or by text inside their markdown content, ignoring case', () => {
  note(alice, 'by-title', { title: 'The Krebs Cycle', content: 'energy' });
  note(alice, 'by-content', { title: 'Cells', content: '## Notes\n\nThe **krebs** cycle runs in mitochondria.' });
  note(alice, 'unicode', { title: 'ÉCOLE', content: '' });
  note(alice, 'other', { title: 'Photosynthesis', content: 'light' });
  note(alice, 'no-title-or-content', { title: undefined, content: undefined });

  expect(ids(searchNotes(db, alice, 'KREBS'))).toEqual(['by-content', 'by-title']);
  expect(ids(searchNotes(db, alice, '  mitochondria '))).toEqual(['by-content']);
  expect(ids(searchNotes(db, alice, 'école'))).toEqual(['unicode']);
  expect(ids(searchNotes(db, alice, '**krebs**'))).toEqual(['by-content']);
});

const inOrder = (docs: { id: string }[]) => docs.map((doc) => doc.id);

test('search finds the notes that hold every word typed, in any order, wherever in the note each one is', () => {
  note(alice, 'title', { title: 'Working memory' });
  note(alice, 'content', { title: 'Recall', content: 'Memory fades.\n\nKeep working at it.' });
  note(alice, 'across', { title: 'Memory', content: 'Still working.' });
  note(alice, 'with-card', { title: 'Memory', flashcard: { front: 'What is it?', back: 'A working store' } });
  note(alice, 'one-word', { title: 'Working hours' });
  note(alice, 'neither', { title: 'Sleep' });

  expect(ids(searchNotes(db, alice, 'memory  working'))).toEqual(['across', 'content', 'title', 'with-card']);
});

test('search puts the notes holding the exact text first, titles before text, then those with more of the words in their title', () => {
  const at = (minute: number) => vi.setSystemTime(new Date(Date.UTC(2026, 2, 1, 9, minute)));
  at(1);
  note(alice, 'exact-title', { title: 'Working memory' });
  at(2);
  note(alice, 'exact-text', { title: 'Baddeley', content: 'His model of working memory.' });
  at(3);
  note(alice, 'title-words', { title: 'Memory, working and long-term' });
  at(4);
  note(alice, 'half-title', { title: 'Memory', content: 'Working on it.' });
  at(5);
  note(alice, 'text-words-older', { title: 'Older', content: 'Memory that is working.' });
  at(6);
  note(alice, 'text-words', { title: 'Newer', content: 'Memory that is working.' });

  expect(inOrder(searchNotes(db, alice, 'working memory'))).toEqual([
    'exact-title',
    'exact-text',
    'title-words',
    'half-title',
    'text-words',
    'text-words-older',
  ]);
});

test('search finds either apostrophe by the other', () => {
  note(alice, 'straight', { title: "The cell's wall" });
  note(alice, 'curly', { title: 'Walls', content: 'A cell’s outer layer.' });
  note(alice, 'none', { title: 'Cells' });

  expect(ids(searchNotes(db, alice, 'cell’s'))).toEqual(['curly', 'straight']);
  expect(ids(searchNotes(db, alice, "cell's"))).toEqual(['curly', 'straight']);
  expect(ids(searchNotes(db, alice, "layer cell's"))).toEqual(['curly']);
});

test('search finds a word typed twice wherever it is, the exact text first', () => {
  note(alice, 'apart', { title: 'Very interesting, very useful' });
  note(alice, 'once', { title: 'Very useful' });
  note(alice, 'exact', { title: 'Praise', content: 'It is very very good.' });
  note(alice, 'neither', { title: 'Useful' });
  createDocument(db, { id: 'deck', userId: alice, contentType: 'deck', title: 'Very useful' });

  const found = inOrder(searchNotes(db, alice, 'very very'));

  expect(found[0]).toBe('exact');
  expect(found.sort()).toEqual(['apart', 'exact', 'once']);
  expect(ids(searchDecks(db, alice, 'very very'))).toEqual(['deck']);
});

test("search ranks a note's flashcard and cloze apart", () => {
  note(alice, 'both', { title: 'n', flashcard: { front: 'membrane, inner', back: '' }, cloze: { text: 'The {{cell}} has an inner membrane' } });
  note(alice, 'front', { title: 'n', flashcard: { front: 'The inner membrane', back: '' }, cloze: { text: 'A {{membrane}}, inner' } });

  expect(searchCards(db, alice, 'inner membrane').map((match) => [match.note.id, match.card])).toEqual([
    ['both', 'cloze'],
    ['front', 'flashcard'],
    ['both', 'flashcard'],
    ['front', 'cloze'],
  ]);
});

test('search takes a whole page pasted into it', () => {
  const pasted = Array.from({ length: 5000 }, (_, i) => `word${i}`).join(' ');
  note(alice, 'whole', { content: pasted });
  note(alice, 'part', { content: 'word1 word2' });

  expect(ids(searchNotes(db, alice, pasted))).toEqual(['whole']);
});

test('search finds the cards and decks that hold every word typed, the exact text first', () => {
  note(alice, 'words', { title: 'n', flashcard: { front: 'Which membrane folds?', back: 'The inner one' } });
  note(alice, 'exact', { title: 'n', cloze: { text: 'The {{cristae}} fold the inner membrane' } });
  note(alice, 'split', { title: 'n', flashcard: { front: 'membrane', back: '' }, cloze: { text: '{{inner}}' } });
  createDocument(db, { id: 'd-words', userId: alice, contentType: 'deck', title: 'Biology of the cell' });
  createDocument(db, { id: 'd-exact', userId: alice, contentType: 'deck', title: 'Cell biology' });
  createDocument(db, { id: 'd-one', userId: alice, contentType: 'deck', title: 'Cells' });

  expect(searchCards(db, alice, 'inner membrane').map((match) => [match.note.id, match.card])).toEqual([
    ['exact', 'cloze'],
    ['words', 'flashcard'],
  ]);
  expect(ids(searchNotes(db, alice, 'inner membrane'))).toEqual(['split']);
  expect(inOrder(searchDecks(db, alice, 'cell biology'))).toEqual(['d-exact', 'd-words']);
});

test('search treats % and _ as plain characters', () => {
  note(alice, 'percent', { title: '100% sure' });
  note(alice, 'plain', { title: '100 sure' });
  note(alice, 'underscore', { title: 'snake_case' });
  note(alice, 'space', { title: 'snake case' });

  expect(ids(searchNotes(db, alice, '0%'))).toEqual(['percent']);
  expect(ids(searchNotes(db, alice, 'e_c'))).toEqual(['underscore']);
});

test('a note stored before card text was kept for search is found by its card text, and is not pushed again', async () => {
  const name = 'before-card-search.db';
  const before = openDriver(name);
  migrate(before, { ...migrations, journal: { ...migrations.journal, entries: migrations.journal.entries.slice(0, 2) } });
  const stored = {
    id: 'old',
    userId: alice,
    contentType: 'note',
    title: 'Gefühle',
    content: '',
    flashcard: { front: 'Was ist ÄRGER?', back: 'Une ÉCOLE' },
    cloze: { text: 'L’{{ÉTÉ}} est chaud' },
    createdAt: 1,
    updatedAt: 1,
    _deleted: false,
  };
  before.run(sql`
    insert into content (user_id, id, document, content_type, deleted, archived, topic_id, next_review_date, title_lower, content_lower, pending_push)
    values (${alice}, 'old', ${JSON.stringify(stored)}, 'note', 0, 0, null, null, 'gefühle', '', 0)
  `);

  const db = await openDatabase(name);

  expect(searchCards(db, alice, 'ärger')).toEqual([{ note: stored, card: 'flashcard' }]);
  expect(searchCards(db, alice, 'école')).toEqual([{ note: stored, card: 'flashcard' }]);
  expect(searchCards(db, alice, 'été')).toEqual([{ note: stored, card: 'cloze' }]);
  expect(documentsToPush(db, alice)).toEqual([]);
});

test('search finds a note by its text as it reads, whether or not the editor stored it with backslashes', () => {
  note(alice, 'escaped', { content: '\\- bullet\\_b with snake\\_case in C:\\\\Users' });
  note(alice, 'plain', { content: 'snake_case' });
  note(alice, 'card', { flashcard: { front: 'What is snake\\_case?', back: '' }, cloze: { text: '{{snake\\_case}} joins words' } });

  expect(ids(searchNotes(db, alice, 'snake_case'))).toEqual(['escaped', 'plain']);
  expect(ids(searchNotes(db, alice, '- bullet_b'))).toEqual(['escaped']);
  expect(ids(searchNotes(db, alice, 'c:\\users'))).toEqual(['escaped']);
  expect(searchCards(db, alice, 'snake_case').map(({ note, card }) => [note.id, card])).toEqual([
    ['card', 'flashcard'],
    ['card', 'cloze'],
  ]);
});

test('a formula blanked in a cloze is shown in the search with no braces left over', () => {
  note(alice, 'half', { title: 'Fractions', cloze: { text: 'Half is {{$\\frac{1}{2}$}} of one' } });

  expect(noteTextFound(getDocument(db, alice, 'half')!, 'half is')).toBe('Half is \\frac{1}{2} of one');
});

test('search finds code by the backslashes it is written with', () => {
  note(alice, 'fenced', { content: 'Use:\n\n```\n\\[a\\]\n```\n\nthen snake\\_case' });
  note(alice, 'inline', { content: 'Type `\\[b\\]` for a\\_b' });

  expect(ids(searchNotes(db, alice, '\\[a\\]'))).toEqual(['fenced']);
  expect(ids(searchNotes(db, alice, 'snake_case'))).toEqual(['fenced']);
  expect(ids(searchNotes(db, alice, '\\[b\\]'))).toEqual(['inline']);
  expect(ids(searchNotes(db, alice, 'a_b'))).toEqual(['inline']);
});

test.each([
  ['three backticks used within a line', '```foo``` starts it\n\nsnake\\_case', 'snake_case'],
  ['a line in a code block that only starts like its end', '```\nfoo\n```abc\n\\[x\\]\n```\n\nsnake\\_case', '\\[x\\]'],
  ['the end of a code block holding a line like it', '```\nfoo\n```abc\n\\[x\\]\n```\n\nsnake\\_case', 'snake_case'],
  ['a code block made by indenting', 'Use:\n\n    \\[x\\]\n\nsnake\\_case', '\\[x\\]'],
  ['a line indented in a list', '- one\n\n    snake\\_case', 'snake_case'],
  ['a code block in a quote that ends with it', '> ```\n> \\[x\\]\nsnake\\_case', 'snake_case'],
  ['a code block in a list that ends with it', '- ```\n  \\[x\\]\n\nsnake\\_case', 'snake_case'],
  ['a code block in a list', '1. Use:\n\n   ```\n   \\[x\\]\n   ```\n2. two', '\\[x\\]'],
])('search finds a note by its text after or in %s', (_, content, query) => {
  note(alice, 'n1', { content });

  expect(ids(searchNotes(db, alice, query))).toEqual(['n1']);
});

test('a note stored before search left out backslashes is found by its text, and is not pushed again', async () => {
  const name = 'before-escapes.db';
  const before = openDriver(name);
  migrate(before, { ...migrations, journal: { ...migrations.journal, entries: migrations.journal.entries.slice(0, 5) } });
  const stored = { id: 'old', userId: alice, contentType: 'note', title: 'Names', content: 'snake\\_case', flashcard: { front: 'a\\_b', back: '' }, createdAt: 1, updatedAt: 1, _deleted: false };
  before.run(sql`
    insert into content (user_id, id, document, content_type, deleted, archived, topic_id, next_review_date, title_lower, content_lower, front_lower, back_lower, cloze_lower, pending_push)
    values (${alice}, 'old', ${JSON.stringify(stored)}, 'note', 0, 0, null, null, 'names', ${'snake\\_case'}, ${'a\\_b'}, '', '', 0)
  `);

  const db = await openDatabase(name);

  expect(searchNotes(db, alice, 'snake_case')).toEqual([stored]);
  expect(searchCards(db, alice, 'a_b')).toEqual([{ note: stored, card: 'flashcard' }]);
  expect(documentsToPush(db, alice)).toEqual([]);
});

test('search finds a note by its tags, with or without the #, in any case and with words of its text', () => {
  note(alice, 'krebs', { title: 'Krebs cycle', tags: ['Exam-1', 'cell biology'] });
  note(alice, 'umlaut', { title: 'Verbs', tags: ['ÜBUNG'] });
  note(alice, 'none', { title: 'Sleep' });

  expect(ids(searchNotes(db, alice, 'exam-1'))).toEqual(['krebs']);
  expect(ids(searchNotes(db, alice, '#exam'))).toEqual(['krebs']);
  expect(ids(searchNotes(db, alice, 'krebs #cell biology'))).toEqual(['krebs']);
  expect(ids(searchNotes(db, alice, '#übung'))).toEqual(['umlaut']);
  expect(ids(searchNotes(db, alice, '#biology'))).toEqual([]);

  updateDocument(db, alice, 'krebs', { tags: ['done'] });
  expect(ids(searchNotes(db, alice, '#exam'))).toEqual([]);
});

test('a note stored before search read tags is found by its tag, and is not pushed again', async () => {
  const name = 'before-tag-search.db';
  const before = openDriver(name);
  migrate(before, { ...migrations, journal: { ...migrations.journal, entries: migrations.journal.entries.slice(0, 6) } });
  const stored = { id: 'old', userId: alice, contentType: 'note', title: 'Krebs', content: '', tags: ['exam'], createdAt: 1, updatedAt: 1, _deleted: false };
  before.run(sql`
    insert into content (user_id, id, document, content_type, deleted, archived, topic_id, next_review_date, title_lower, content_lower, front_lower, back_lower, cloze_lower, pending_push)
    values (${alice}, 'old', ${JSON.stringify(stored)}, 'note', 0, 0, null, null, 'krebs', '', '', '', '', 0)
  `);

  const db = await openDatabase(name);

  expect(searchNotes(db, alice, '#exam')).toEqual([stored]);
  expect(documentsToPush(db, alice)).toEqual([]);
});

test('a search for nothing returns all notes', () => {
  note(alice, 'a');
  note(alice, 'b');

  expect(ids(searchNotes(db, alice, '  '))).toEqual(['a', 'b']);
});

test('no query, read or write reaches another user\'s documents', () => {
  for (const userId of [alice, bob]) {
    createDocument(db, { id: 't1', userId, contentType: 'topic', title: 'Biology' });
    createDocument(db, { id: 'd1', userId, contentType: 'deck', title: 'Cells', topicId: 't1' });
    note(userId, 'n1', {
      title: 'Krebs',
      content: 'cycle',
      topicId: 'd1',
      owner: userId,
      reviewData: { nextReviewDate: '2026-02-01T00:00:00.000Z' },
    });
  }
  note(bob, 'bob-only', { title: 'Krebs', topicId: 'd1', reviewData: { nextReviewDate: '2026-02-01T00:00:00.000Z' } });

  updateDocument(db, alice, 'n1', { content: 'changed' });
  deleteDocument(db, alice, 't1');

  const seenByAlice = [
    ...allNotes(db, alice),
    ...notesByDeck(db, alice, 'd1'),
    ...dueNotes(db, alice),
    ...searchNotes(db, alice, 'krebs'),
    ...decks(db, alice),
    ...decksByTopic(db, alice, 't1'),
    ...topics(db, alice),
    ...documentsToPush(db, alice),
    getDocument(db, alice, 'n1')!,
  ];
  expect(seenByAlice.length).toBeGreaterThan(0);
  expect(seenByAlice.every((doc) => doc.userId === alice)).toBe(true);
  expect(getDocument(db, alice, 'bob-only')).toBeUndefined();
  expect(getDocument(db, bob, 'n1')).toMatchObject({ content: 'cycle', owner: bob });
  expect(getDocument(db, bob, 't1')).toMatchObject({ _deleted: false });
  expect(() => updateDocument(db, alice, 'bob-only', { title: 'x' })).toThrow();
  expect(() => deleteDocument(db, alice, 'bob-only')).toThrow();
  expect(getDocument(db, bob, 'bob-only')).toMatchObject({ title: 'Krebs', _deleted: false });
});

test("tags are every tag on the user's notes, archived ones included, once each and sorted as the web sorts them", () => {
  note(alice, 'n1', { tags: ['organelles', 'Energy'] });
  note(alice, 'n2', { tags: ['energy', 'organelles'], isArchived: true });
  note(alice, 'n3');
  note(alice, 'gone', { tags: ['deleted-only'] });
  deleteDocument(db, alice, 'gone');
  createDocument(db, { id: 'd1', userId: alice, contentType: 'deck', title: 'Deck', tags: ['deck-tag'] });
  note(bob, 'b1', { tags: ['bobs'] });

  expect(tags(db, alice)).toEqual(['Energy', 'energy', 'organelles']);
  expect(tags(db, bob)).toEqual(['bobs']);
});
