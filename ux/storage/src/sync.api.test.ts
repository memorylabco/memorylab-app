import { randomUUID } from 'node:crypto';
import { beforeEach, expect, test } from 'vitest';

import { aiMode, changeAiMode } from './aiMode';
import { connections, noteConnections, removeConnection, restoreConnection, saveConnection } from './connections';
import { allNotes, createNote, documentsToPush, editNote, recordReviewDay, reviewDates } from './content';
import type { Database } from './database';
import { onboardingCompleted, skipOnboarding } from './onboarding';
import { openDatabase } from './test/nodeDatabase';
import { syncContent } from './sync';

const apiUrl = process.env.CONTENT_API_URL;
if (!apiUrl) throw new Error('Set CONTENT_API_URL to the sync test host, such as http://localhost:5080/api');

let userId: string;
let opened = 0;
let offline: Set<Database>;

beforeEach(() => {
  userId = `phone-sync-${randomUUID()}`;
  offline = new Set();
});

const phone = () => openDatabase(`sync-api-${++opened}.db`);

function sync(db: Database) {
  return syncContent(db, userId, (path, init) => {
    if (offline.has(db)) return Promise.reject(new TypeError('Network request failed'));
    const headers = new Headers(init.headers);
    headers.set('X-USER-AUTH', `test-user:${userId}`);
    return fetch(`${apiUrl}${path}`, { ...init, headers });
  });
}

const titles = (db: Database) => allNotes(db, userId).map((doc) => doc.title);

const note = (title: string) => ({ title, content: `${title} content` });

test('an edit made offline on the phone reaches a second client', async () => {
  const first = await phone();
  const second = await phone();
  createNote(first, userId, 'n1', note('Draft'));
  await sync(first);
  await sync(second);
  expect(titles(second)).toEqual(['Draft']);

  offline.add(first);
  editNote(first, userId, 'n1', note('Written on the train'));
  await expect(sync(first)).rejects.toThrow();
  offline.delete(first);
  await sync(first);
  await sync(second);

  expect(titles(second)).toEqual(['Written on the train']);
  expect(documentsToPush(first, userId)).toEqual([]);
});

test('a conflicting edit resolves to the later one on both clients', async () => {
  const first = await phone();
  const second = await phone();
  createNote(first, userId, 'n1', note('Original'));
  await sync(first);
  await sync(second);

  offline.add(first);
  offline.add(second);
  editNote(first, userId, 'n1', note('Earlier edit'));
  await new Promise((resolve) => setTimeout(resolve, 5));
  editNote(second, userId, 'n1', note('Later edit'));
  offline.clear();

  await sync(second);
  await sync(first);
  await sync(second);

  expect(titles(first)).toEqual(['Later edit']);
  expect(titles(second)).toEqual(['Later edit']);
  expect(documentsToPush(first, userId)).toEqual([]);
  expect(documentsToPush(second, userId)).toEqual([]);
});

test('a later edit that reaches the server second still wins on both clients', async () => {
  const first = await phone();
  const second = await phone();
  createNote(first, userId, 'n1', note('Original'));
  await sync(first);
  await sync(second);

  offline.add(first);
  offline.add(second);
  editNote(second, userId, 'n1', note('Earlier edit'));
  await new Promise((resolve) => setTimeout(resolve, 5));
  editNote(first, userId, 'n1', note('Later edit'));
  offline.clear();

  await sync(second);
  await sync(first);
  await sync(second);

  expect(titles(first)).toEqual(['Later edit']);
  expect(titles(second)).toEqual(['Later edit']);
});

test('two clients that each save the same review day end with one copy and nothing left to push', async () => {
  const first = await phone();
  const second = await phone();
  recordReviewDay(first, userId, new Date());
  await sync(first);
  await new Promise((resolve) => setTimeout(resolve, 5));
  recordReviewDay(second, userId, new Date());

  await sync(second);
  await sync(first);
  const third = await phone();
  await sync(third);

  expect(reviewDates(third, userId)).toHaveLength(1);
  expect(reviewDates(first, userId)).toEqual(reviewDates(third, userId));
  expect(reviewDates(second, userId)).toEqual(reviewDates(third, userId));
  expect(documentsToPush(first, userId)).toEqual([]);
  expect(documentsToPush(second, userId)).toEqual([]);
});

test('a connection made on one client reaches a second with every field, and its removal follows as removed', async () => {
  const first = await phone();
  const second = await phone();
  const connection = {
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
  const { id } = saveConnection(first, userId, connection);
  saveConnection(first, userId, { fromNoteId: 'n1', toNoteId: 'n2' });

  await sync(first);
  await sync(second);

  expect(noteConnections(second, userId, 'spaced-repetition')).toEqual([expect.objectContaining(connection)]);
  expect(noteConnections(second, userId, 'n2')).toEqual([
    expect.objectContaining({ relation: null, reason: null, madeBy: 'person', model: null, confidence: null }),
  ]);

  await new Promise((resolve) => setTimeout(resolve, 5));
  removeConnection(first, userId, id);
  await sync(first);
  await sync(second);

  expect(noteConnections(second, userId, 'spaced-repetition')).toEqual([
    expect.objectContaining({ ...connection, state: 'removed', _deleted: false }),
  ]);
  expect(connections(second, userId)).toHaveLength(2);
  expect(documentsToPush(first, userId)).toEqual([]);
});

test('a connection restored after its removal synced reaches a second client applied, with every field, and stays so', async () => {
  const first = await phone();
  const second = await phone();
  const connection = {
    fromNoteId: 'forgetting-curve',
    toNoteId: 'spaced-repetition',
    relation: 'causes',
    reason: 'Spaced repetition was devised to flatten the forgetting curve.',
    fromQuestion: 'What does spaced repetition set out to counter?',
    toQuestion: 'The forgetting curve: what technique does it lead to?',
    madeBy: 'ai',
    model: 'gpt-5-mini',
    confidence: 0.82,
    state: 'applied',
  } as const;
  const { id } = saveConnection(first, userId, connection);
  await sync(first);
  await new Promise((resolve) => setTimeout(resolve, 5));
  removeConnection(first, userId, id);
  await sync(first);
  await sync(second);
  expect(noteConnections(second, userId, 'spaced-repetition')).toEqual([expect.objectContaining({ state: 'removed' })]);

  await new Promise((resolve) => setTimeout(resolve, 5));
  restoreConnection(first, userId, id);
  await sync(first);
  await sync(second);
  await sync(first);

  for (const client of [first, second]) {
    expect(noteConnections(client, userId, 'spaced-repetition')).toEqual([expect.objectContaining({ ...connection, _deleted: false })]);
  }
  expect(documentsToPush(first, userId)).toEqual([]);
});

test('a new account’s first client saves it as Autopilot, notes made before that sync and all, and a second client keeps the mode chosen since', async () => {
  const first = await phone();
  createNote(first, userId, 'n1', note('Made before the first sync'));

  await sync(first);
  expect(aiMode(first, userId)).toBe('autopilot');
  expect(documentsToPush(first, userId)).toEqual([]);

  changeAiMode(first, userId, 'copilot');
  await sync(first);
  const second = await phone();
  await sync(second);

  expect(aiMode(second, userId)).toBe('copilot');
  expect(documentsToPush(first, userId)).toEqual([]);
  expect(documentsToPush(second, userId)).toEqual([]);
});

test('a mode chosen on a second client before its first sync wins over a new account’s default', async () => {
  const first = await phone();
  const second = await phone();
  changeAiMode(second, userId, 'copilot');

  await sync(first);
  await sync(second);
  await sync(first);

  expect(aiMode(first, userId)).toBe('copilot');
  expect(aiMode(second, userId)).toBe('copilot');
  expect(documentsToPush(second, userId)).toEqual([]);
});

test('onboarding skipped on one client reads as completed on a second, which keeps the mode chosen there', async () => {
  const first = await phone();
  const second = await phone();
  await sync(first);
  await sync(second);
  changeAiMode(second, userId, 'copilot');
  await sync(second);
  await sync(first);

  skipOnboarding(first, userId);
  await sync(first);
  await sync(second);

  expect(onboardingCompleted(second, userId)).toBe(true);
  expect(aiMode(second, userId)).toBe('copilot');
  expect(documentsToPush(first, userId)).toEqual([]);
});
