import { randomUUID } from 'node:crypto';
import { beforeEach, expect, test } from 'vitest';

import { allNotes, createNote, documentsToPush, editNote, recordReviewDay, reviewDates } from './content';
import type { Database } from './database';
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
