import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { createDocument, deleteDocument, documentsToPush, removeUserData } from './content';
import {
  connectionCandidates,
  connections,
  listedConnections,
  noteConnections,
  removeConnection,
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
