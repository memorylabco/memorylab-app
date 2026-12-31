import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { createDocument, createNote, deleteDocument, documentsToPush, getDocument, removeUserData } from './content';
import {
  connectionCandidates,
  connections,
  listedConnections,
  noteConnections,
  readingConnections,
  removeConnection,
  restoreConnection,
  saveConnection,
} from './connections';
import type { Database } from './database';
import { openDatabase } from './test/nodeDatabase';

const alice = 'alice';
const bob = 'bob';

let db: Database;
let opened = 0;

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date('2026-03-01T09:00:00.000Z') });
  db = await openDatabase(`connections-${++opened}.db`);
});

afterEach(() => {
  vi.useRealTimers();
});

const aiConnection = {
  fromNoteId: 'forgetting-curve',
  toNoteId: 'spaced-repetition',
  relation: 'causes',
  reason: 'Spaced repetition was devised to flatten the forgetting curve.',
  fromQuestion: 'What does spaced repetition set out to counter?',
  toQuestion: 'The forgetting curve: what technique does it lead to?',
  madeBy: 'ai',
  model: 'gpt-5-mini',
  confidence: 0.82,
  state: 'toCheck',
} as const;

test('a connection is read with each of its two notes, with every field it was saved with', () => {
  saveConnection(db, alice, aiConnection);

  const fromEnd = noteConnections(db, alice, 'forgetting-curve');
  const toEnd = noteConnections(db, alice, 'spaced-repetition');

  expect(fromEnd).toEqual([expect.objectContaining({ ...aiConnection, contentType: 'connection', userId: alice })]);
  expect(toEnd).toEqual(fromEnd);
  expect(connections(db, alice)).toEqual(fromEnd);
  expect(noteConnections(db, alice, 'mitochondria')).toEqual([]);
  expect(connections(db, bob)).toEqual([]);
});

test('a connection a person makes has no type, reason, questions, model or confidence until AI fills them in, and is applied', () => {
  saveConnection(db, alice, { fromNoteId: 'n1', toNoteId: 'n2' });

  expect(connections(db, alice)).toEqual([
    expect.objectContaining({
      fromNoteId: 'n1',
      toNoteId: 'n2',
      relation: null,
      reason: null,
      fromQuestion: null,
      toQuestion: null,
      madeBy: 'person',
      model: null,
      confidence: null,
      state: 'applied',
    }),
  ]);
});

test('connecting a pair again, in either order, replaces the pair’s one connection', () => {
  saveConnection(db, alice, aiConnection);
  saveConnection(db, alice, { fromNoteId: 'spaced-repetition', toNoteId: 'forgetting-curve' });

  expect(connections(db, alice)).toEqual([
    expect.objectContaining({
      fromNoteId: 'spaced-repetition',
      toNoteId: 'forgetting-curve',
      madeBy: 'person',
      relation: null,
      model: null,
      confidence: null,
      state: 'applied',
    }),
  ]);
});

test('two pairs whose note ids join the same way keep a connection each', () => {
  saveConnection(db, alice, { fromNoteId: 'a', toNoteId: 'b-c' });
  saveConnection(db, alice, { fromNoteId: 'a-b', toNoteId: 'c' });

  expect(noteConnections(db, alice, 'b-c')).toEqual([expect.objectContaining({ fromNoteId: 'a', toNoteId: 'b-c' })]);
  expect(noteConnections(db, alice, 'a-b')).toEqual([expect.objectContaining({ fromNoteId: 'a-b', toNoteId: 'c' })]);
});

test('a removed connection stays stored as removed, and waits to be pushed as removed', () => {
  const saved = saveConnection(db, alice, aiConnection);
  vi.setSystemTime(new Date('2026-03-01T09:01:00.000Z'));

  removeConnection(db, alice, saved.id);

  const removed = { ...aiConnection, id: saved.id, state: 'removed', _deleted: false };
  expect(noteConnections(db, alice, 'forgetting-curve')).toEqual([expect.objectContaining(removed)]);
  expect(documentsToPush(db, alice)).toEqual([
    expect.objectContaining({ ...removed, updatedAt: Date.parse('2026-03-01T09:01:00.000Z') }),
  ]);
});

test('a removed connection is restored applied, with every other field it had, and waits to be pushed', () => {
  const saved = saveConnection(db, alice, { ...aiConnection, state: 'applied' });
  removeConnection(db, alice, saved.id);
  vi.setSystemTime(new Date('2026-03-01T09:02:00.000Z'));

  restoreConnection(db, alice, saved.id);

  const restored = { ...aiConnection, id: saved.id, state: 'applied', _deleted: false };
  expect(noteConnections(db, alice, 'forgetting-curve')).toEqual([expect.objectContaining(restored)]);
  expect(documentsToPush(db, alice)).toEqual([
    expect.objectContaining({ ...restored, updatedAt: Date.parse('2026-03-01T09:02:00.000Z') }),
  ]);
});

test('only a connection can be restored, and only by its own user', () => {
  const saved = saveConnection(db, bob, aiConnection);
  removeConnection(db, bob, saved.id);
  createNote(db, alice, 'n1', { title: 'Mitochondria', content: '', tags: [], topicId: null });

  expect(() => restoreConnection(db, alice, saved.id)).toThrow();
  expect(() => restoreConnection(db, alice, 'n1')).toThrow();
  expect(noteConnections(db, bob, 'forgetting-curve')).toEqual([expect.objectContaining({ state: 'removed' })]);
  expect(getDocument(db, alice, 'n1')).not.toHaveProperty('state');
});

test('a note cannot be connected to itself', () => {
  expect(() => saveConnection(db, alice, { fromNoteId: 'n1', toNoteId: 'n1' })).toThrow();
  expect(connections(db, alice)).toEqual([]);
});

test('removing a user’s data removes their connections, removed ones included, and leaves another user’s', () => {
  saveConnection(db, alice, aiConnection);
  removeConnection(db, alice, saveConnection(db, alice, { fromNoteId: 'n1', toNoteId: 'n2' }).id);
  saveConnection(db, bob, aiConnection);

  removeUserData(db, alice);

  expect(connections(db, alice)).toEqual([]);
  expect(connections(db, bob)).toHaveLength(1);
});

function seedNote(userId: string, id: string, title: unknown, fields: Record<string, unknown> = {}) {
  createDocument(db, { id, userId, contentType: 'note', title, content: '', tags: [], ...fields });
}

const listed = (noteId: string) => listedConnections(db, alice, noteId).map(({ noteId: other, title }) => [other, title]);

test('a note’s connections are listed with the note at the other end, by its title, whichever end the note is', () => {
  seedNote(alice, 'spaced-repetition', 'Spaced repetition');
  seedNote(alice, 'forgetting-curve', 'The forgetting curve');
  seedNote(alice, 'leitner', 'Leitner boxes');
  seedNote(alice, 'active-recall', 'Active recall');
  saveConnection(db, alice, { ...aiConnection, state: 'applied' });
  saveConnection(db, alice, { fromNoteId: 'leitner', toNoteId: 'spaced-repetition', relation: 'exampleOf', reason: 'A schedule by boxes.' });
  saveConnection(db, alice, { fromNoteId: 'spaced-repetition', toNoteId: 'active-recall' });

  expect(listed('spaced-repetition')).toEqual([
    ['active-recall', 'Active recall'],
    ['leitner', 'Leitner boxes'],
    ['forgetting-curve', 'The forgetting curve'],
  ]);
  expect(listedConnections(db, alice, 'spaced-repetition')[1]).toMatchObject({
    fromNoteId: 'leitner',
    toNoteId: 'spaced-repetition',
    relation: 'exampleOf',
    reason: 'A schedule by boxes.',
    madeBy: 'person',
  });
  expect(listedConnections(db, alice, 'forgetting-curve')).toEqual([
    expect.objectContaining({ ...aiConnection, state: 'applied', noteId: 'spaced-repetition', title: 'Spaced repetition' }),
  ]);
  expect(listedConnections(db, bob, 'spaced-repetition')).toEqual([]);
});

test('a connection removed, outdated or to check is not listed', () => {
  for (const id of ['a', 'b', 'c', 'd']) seedNote(alice, id, id.toUpperCase());
  removeConnection(db, alice, saveConnection(db, alice, { fromNoteId: 'a', toNoteId: 'b' }).id);
  saveConnection(db, alice, { ...aiConnection, fromNoteId: 'a', toNoteId: 'c', state: 'outdated' });
  saveConnection(db, alice, { ...aiConnection, fromNoteId: 'd', toNoteId: 'a', state: 'toCheck' });

  expect(listed('a')).toEqual([]);
});

test('a connection to an archived or deleted note, or to one not on this device, is not listed', () => {
  seedNote(alice, 'a', 'A');
  seedNote(alice, 'archived', 'Archived', { isArchived: true });
  seedNote(alice, 'deleted', 'Deleted');
  deleteDocument(db, alice, 'deleted');
  createDocument(db, { id: 'deck', userId: alice, contentType: 'deck', title: 'Not a note' });
  for (const other of ['archived', 'deleted', 'missing', 'deck']) saveConnection(db, alice, { fromNoteId: 'a', toNoteId: other });

  expect(listed('a')).toEqual([]);
});

test('a connection whose other note has no title is listed as an untitled note', () => {
  seedNote(alice, 'a', 'A');
  seedNote(alice, 'blank', '  ');
  seedNote(alice, 'none', undefined);
  saveConnection(db, alice, { fromNoteId: 'a', toNoteId: 'blank' });
  saveConnection(db, alice, { fromNoteId: 'none', toNoteId: 'a' });

  expect(listed('a')).toEqual([
    ['blank', 'Untitled note'],
    ['none', 'Untitled note'],
  ]);
});

test('the notes a note can be connected to are those given that are live and unarchived, in the order given', () => {
  seedNote(alice, 'a', 'A');
  seedNote(alice, 'krebs', 'Krebs cycle');
  seedNote(alice, 'golgi', 'Golgi apparatus');
  seedNote(alice, 'untitled', '');
  seedNote(alice, 'archived', 'Archived', { isArchived: true });
  seedNote(alice, 'deleted', 'Deleted');
  deleteDocument(db, alice, 'deleted');
  createDocument(db, { id: 'deck', userId: alice, contentType: 'deck', title: 'Not a note' });
  seedNote(bob, 'bobs', 'Bob’s note');

  expect(
    connectionCandidates(db, alice, 'a', ['golgi', 'archived', 'deleted', 'missing', 'deck', 'bobs', 'untitled', 'krebs', 'golgi']),
  ).toEqual([
    { id: 'golgi', title: 'Golgi apparatus' },
    { id: 'untitled', title: 'Untitled note' },
    { id: 'krebs', title: 'Krebs cycle' },
  ]);
});

test('a note can’t be connected to itself or to a note it is connected to, but can be to one whose connection was removed or outdated', () => {
  for (const id of ['a', 'b', 'c', 'd', 'e']) seedNote(alice, id, id.toUpperCase());
  saveConnection(db, alice, { fromNoteId: 'b', toNoteId: 'a' });
  removeConnection(db, alice, saveConnection(db, alice, { fromNoteId: 'a', toNoteId: 'c' }).id);
  saveConnection(db, alice, { ...aiConnection, fromNoteId: 'a', toNoteId: 'd', state: 'outdated' });

  expect(connectionCandidates(db, alice, 'a', ['a', 'b', 'c', 'd', 'e']).map(({ id }) => id)).toEqual(['c', 'd', 'e']);
});

const read = (noteIds: string[], userId = alice) =>
  readingConnections(db, userId, noteIds).map(({ captureNoteId, noteId, title }) => [captureNoteId, noteId, title]);

test('a capture’s notes are listed with the notes from other sources they connect to, and not with notes from their own source', () => {
  seedNote(alice, 'krebs', 'Krebs cycle', { referenceId: 'page-1' });
  seedNote(alice, 'atp', 'ATP', { referenceId: 'page-1' });
  seedNote(alice, 'glycolysis', 'Glycolysis', { referenceId: 'page-1' });
  seedNote(alice, 'mitochondria', 'Mitochondria', { referenceId: 'page-2' });
  seedNote(alice, 'enzymes', 'Enzymes');
  saveConnection(db, alice, { ...aiConnection, fromNoteId: 'krebs', toNoteId: 'mitochondria', relation: 'partOf', state: 'applied' });
  saveConnection(db, alice, { fromNoteId: 'enzymes', toNoteId: 'atp', relation: 'causes', reason: 'Enzymes make ATP.' });
  saveConnection(db, alice, { fromNoteId: 'krebs', toNoteId: 'glycolysis' });
  saveConnection(db, alice, { fromNoteId: 'krebs', toNoteId: 'atp' });

  expect(read(['krebs', 'atp'])).toEqual([
    ['krebs', 'mitochondria', 'Mitochondria'],
    ['atp', 'enzymes', 'Enzymes'],
  ]);
  expect(readingConnections(db, alice, ['krebs', 'atp'])[1]).toMatchObject({
    fromNoteId: 'enzymes',
    toNoteId: 'atp',
    relation: 'causes',
    reason: 'Enzymes make ATP.',
  });
  expect(read(['krebs', 'atp'], bob)).toEqual([]);
});

test('a note with no source, such as a Quick add, connects to another note with none', () => {
  seedNote(alice, 'quick', 'Quick');
  seedNote(alice, 'earlier', 'Earlier quick');
  saveConnection(db, alice, { fromNoteId: 'quick', toNoteId: 'earlier' });

  expect(read(['quick'])).toEqual([['quick', 'earlier', 'Earlier quick']]);
});

test('a capture with no connections, or none applied to a live note, lists none', () => {
  for (const id of ['new', 'removed', 'outdated', 'to-check']) seedNote(alice, id, id, { referenceId: id });
  seedNote(alice, 'archived', 'Archived', { isArchived: true });
  seedNote(alice, 'deleted', 'Deleted');
  deleteDocument(db, alice, 'deleted');

  expect(read(['new'])).toEqual([]);

  removeConnection(db, alice, saveConnection(db, alice, { fromNoteId: 'new', toNoteId: 'removed' }).id);
  saveConnection(db, alice, { ...aiConnection, fromNoteId: 'new', toNoteId: 'outdated', state: 'outdated' });
  saveConnection(db, alice, { ...aiConnection, fromNoteId: 'to-check', toNoteId: 'new', state: 'toCheck' });
  for (const other of ['archived', 'deleted', 'missing']) saveConnection(db, alice, { fromNoteId: 'new', toNoteId: other });

  expect(read(['new'])).toEqual([]);
  expect(read([])).toEqual([]);
});

test('each other note is listed once, by its surest connection, the surest first and then by title', () => {
  seedNote(alice, 'c1', 'C1', { referenceId: 'page-1' });
  seedNote(alice, 'c2', 'C2', { referenceId: 'page-1' });
  seedNote(alice, 'both', 'Both', { referenceId: 'page-2' });
  seedNote(alice, 'sure', 'Sure', { referenceId: 'page-2' });
  seedNote(alice, 'by-hand-b', 'B by hand', { referenceId: 'page-3' });
  seedNote(alice, 'by-hand-a', 'A by hand', { referenceId: 'page-3' });
  const ai = (fromNoteId: string, toNoteId: string, confidence: number) =>
    saveConnection(db, alice, { ...aiConnection, fromNoteId, toNoteId, confidence, state: 'applied' });
  ai('c1', 'both', 0.5);
  ai('both', 'c2', 0.7);
  ai('c1', 'sure', 0.9);
  saveConnection(db, alice, { fromNoteId: 'c2', toNoteId: 'by-hand-b' });
  saveConnection(db, alice, { fromNoteId: 'c1', toNoteId: 'by-hand-a' });

  expect(read(['c1', 'c2'])).toEqual([
    ['c1', 'sure', 'Sure'],
    ['c2', 'both', 'Both'],
    ['c1', 'by-hand-a', 'A by hand'],
    ['c2', 'by-hand-b', 'B by hand'],
  ]);
});
