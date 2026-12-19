import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { documentsToPush, removeUserData } from './content';
import { connections, noteConnections, removeConnection, saveConnection } from './connections';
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
