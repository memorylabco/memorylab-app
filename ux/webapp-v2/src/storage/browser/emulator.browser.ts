import { localDate, schedulingSettings } from '@memorylab/core';
import {
  dueNotes,
  editNote,
  getDocument,
  noteConnections,
  removeConnection,
  reviewDates,
  reviews,
  syncContent,
  type Database,
} from '@memorylab/storage';
import { openDatabase } from '@memorylab/storage/test/nodeDatabase';
import { randomUUID } from 'node:crypto';

import { expect, note, test } from './fixtures';

// The sync test host on the Cosmos DB emulator, as CI's Content API job starts it.
const host = process.env.CONTENT_API_URL;
const user = `v2-sync-${randomUUID()}`;

test.use({ upstream: host, apiUser: user });
test.skip(!host, 'Set CONTENT_API_URL to the sync test host, such as http://localhost:5080/api');

/** The phone, on ux/storage's sync client and better-sqlite3. */
function phone(account = user) {
  const db: Database = openDatabase(`phone-${account}.db`);
  const sync = () =>
    syncContent(db, account, (path, init) => {
      const headers = new Headers(init.headers);
      headers.set('X-USER-AUTH', `test-user:${account}`);
      return fetch(`${host}${path}`, { ...init, headers });
    });
  return { db, sync };
}

test('a note written in v2 with the network off reaches the phone once the browser reconnects, and an edit on the phone reaches v2', async ({
  api,
  tabs,
}) => {
  api.accept('v2-token');
  const v2 = await tabs.open({ token: 'v2-token', user });
  await expect(v2.finished).toHaveText('true');

  api.offline = true;
  await v2.write('createNote', user, 'n1', note('Written offline in v2'));
  await expect(v2.unsent).toHaveText('1');
  api.offline = false;
  await v2.online();
  await expect(v2.unsent).toHaveText('0');

  const { db, sync } = phone();
  await sync();
  expect(getDocument(db, user, 'n1')?.title).toBe('Written offline in v2');

  editNote(db, user, 'n1', note('Edited on the phone'));
  await sync();
  await v2.setVisible(false);
  await v2.setVisible(true);

  await expect.poll(async () => (await v2.read('getDocument', user, 'n1'))?.title).toBe('Edited on the phone');
});

test.describe('a connection between notes', () => {
  test.use({ apiUser: async ({}, use) => use(`v2-connect-${randomUUID()}`) });

  test('a connection made in v2 reaches the phone with every field, and its removal on the phone reaches v2 as removed', async ({
    api,
    apiUser: connector,
    tabs,
  }) => {
    api.accept('v2-token');
    const v2 = await tabs.open({ token: 'v2-token', user: connector });
    await expect(v2.finished).toHaveText('true');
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

    const { id } = await v2.write('saveConnection', connector, connection);
    await expect.poll(async () => (await v2.read('documentsToPush', connector)).length).toBe(0);

    const { db, sync } = phone(connector);
    await sync();
    expect(noteConnections(db, connector, 'spaced-repetition')).toEqual([expect.objectContaining(connection)]);

    await new Promise((resolve) => setTimeout(resolve, 5));
    removeConnection(db, connector, id);
    await sync();
    await v2.setVisible(false);
    await v2.setVisible(true);

    await expect
      .poll(() => v2.read('noteConnections', connector, 'forgetting-curve'))
      .toEqual([expect.objectContaining({ ...connection, state: 'removed', _deleted: false })]);
  });
});

// The server sends dates back as it parsed them, which can drop trailing zeros from the milliseconds.
const schedule = ({ nextReviewDate, fsrs }: Record<string, any>) => ({
  nextReviewDate: Date.parse(nextReviewDate),
  fsrs: fsrs && { ...fsrs, lastReviewAt: Date.parse(fsrs.lastReviewAt) },
});

test.describe('a revision done offline', () => {
  test.use({ apiUser: async ({}, use) => use(`v2-revise-${randomUUID()}`) });

  test('a note rated in v2 with the network off reaches the phone with its new schedule, review and review day once the browser reconnects', async ({
    api,
    apiUser: reviser,
    tabs,
  }) => {
    api.accept('v2-token');
    const v2 = await tabs.open({ token: 'v2-token', user: reviser });
    await expect(v2.finished).toHaveText('true');
    const yesterday = new Date(Date.now() - 86_400_000).toISOString();
    await v2.write('createDocument', {
      id: 'n1',
      userId: reviser,
      contentType: 'note',
      ...note('Due for revision'),
      reviewData: { nextReviewDate: yesterday },
    });
    const unsent = async () => (await v2.read('documentsToPush', reviser)).map((doc) => doc.id);
    await expect.poll(unsent).toEqual([]);
    const { db, sync } = phone(reviser);
    await sync();
    expect(dueNotes(db, reviser).map((due) => due.id)).toEqual(['n1']);

    api.offline = true;
    const time = new Date();
    const { reviewData: rated } = await v2.write('saveRating', reviser, 'n1', 'Easy', { kind: 'recall' }, schedulingSettings(), time);
    const reviewId = `review-n1-${localDate(time)}`;
    expect(await unsent()).toEqual(expect.arrayContaining(['n1', reviewId]));
    api.offline = false;
    await v2.online();
    await expect.poll(unsent).toEqual([]);

    await sync();
    expect(schedule(getDocument(db, reviser, 'n1')?.reviewData)).toEqual(schedule(rated));
    const received = reviews(db, reviser).map(({ id, noteId, rating, exercise, connectionId }) => ({ id, noteId, rating, exercise, connectionId }));
    expect(received).toEqual([{ id: reviewId, noteId: 'n1', rating: 'Easy', exercise: 'recall', connectionId: null }]);
    expect(reviewDates(db, reviser)).toEqual([localDate(time)]);
    expect(dueNotes(db, reviser)).toEqual([]);
  });
});

test.describe('an account deleted while a request is on the server', () => {
  // A deleted account can't push again, so each run deletes one of its own.
  test.use({ apiUser: async ({}, use) => use(`v2-delete-${randomUUID()}`) });

  const testHost = (path: string, method = 'POST') => fetch(`${host}/test${path}`, { method });

  test('a push the server took before the deletion, from a tab that lost the database meanwhile, leaves nothing on the server', async ({
    api,
    apiUser: deleted,
    tabs,
  }) => {
    api.accept('token-a', 'token-b');
    const a = await tabs.openApp('/', { token: 'token-a', user: deleted });
    await a.holds();
    await expect.poll(async () => (await a.read('syncStatus', deleted)).finished).toBe(true);

    await testHost(`/hold-next-write/${deleted}`);
    await a.write('createNote', deleted, 'n1', note('Sent before the deletion'));
    await expect.poll(async () => (await testHost(`/held/${deleted}`, 'GET')).json()).toBe(true);
    await a.fire('delete', 'deleteAccount');
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(api.received.map((request) => request.path)).not.toContain('/account/delete');
    await tabs.openApp('/', { token: 'token-b', user: deleted });

    expect(await a.settled('delete')).toMatchObject({ ok: true });
    await testHost(`/release/${deleted}`);
    await expect.poll(() => api.inFlight()).toBe(0);

    const pulled = await fetch(`${host}/sync/pull`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-USER-AUTH': `test-user:${deleted}` },
      body: JSON.stringify({ checkpoint: null, batchSize: 100 }),
    });
    expect(((await pulled.json()).documents as { id: string }[]).map((document) => document.id)).toEqual([]);
  });
});
