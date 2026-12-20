import { schedulingSettings } from '@memorylab/core';
import { documentsToPush, getDocument, openDatabase, syncContent, type Database } from '@memorylab/storage';

import { openDriver } from '../storage/nodeDriver';
import { acceptIdToken, contentServer, env, network, user, type ContentServer } from '../test/fakes';
import { review } from './revision';

let server: ContentServer;
let opened = 0;

beforeEach(() => {
  jest.useFakeTimers({ now: new Date('2026-03-01T09:00:00.000Z'), advanceTimers: true });
  server = network.server = contentServer();
  acceptIdToken('phone-id-token');
});

afterEach(() => {
  jest.useRealTimers();
});

const phone = () => openDatabase(openDriver(`review-sync-${++opened}.db`));

// What the app's authorizedFetch sends.
function request(path: string, init: RequestInit) {
  const headers = new Headers(init.headers);
  headers.set('X-USER-AUTH', 'phone-id-token');
  return fetch(`${env.contentApiUrl}${path}`, { ...init, headers });
}

const sync = (db: Database) => syncContent(db, user.id, request);

const pushedRows = () => server.pushes.flat();

test('two phones reviewing on the same day end with one review day, pushed no more than once again', async () => {
  const due = { nextReviewDate: '2026-02-01T00:00:00.000Z' };
  server.save({ id: 'n1', title: 'First', reviewData: due });
  server.save({ id: 'n2', title: 'Second', reviewData: due });
  const first = await phone();
  const second = await phone();
  await sync(first);
  await sync(second);
  jest.setSystemTime(new Date(2026, 2, 1, 9, 0));
  acceptIdToken('phone-id-token');

  review(first, user.id, 'n1', { next: due.nextReviewDate, last: undefined }, 'Easy', { kind: 'recall' }, schedulingSettings());
  jest.advanceTimersByTime(60_000);
  review(second, user.id, 'n2', { next: due.nextReviewDate, last: undefined }, 'Easy', { kind: 'recall' }, schedulingSettings());
  await sync(first);
  await sync(second);
  await sync(first);

  const id = 'reviewDay-uid-1-2026-03-01';
  expect(server.get(id)).toMatchObject({ contentType: 'reviewDay', date: '2026-03-01' });
  expect(getDocument(first, user.id, id)).toMatchObject({ date: '2026-03-01', serverEtag: server.get(id)!.serverEtag });
  expect(getDocument(second, user.id, id)).toMatchObject({ date: '2026-03-01', serverEtag: server.get(id)!.serverEtag });
  expect(documentsToPush(first, user.id)).toEqual([]);
  expect(documentsToPush(second, user.id)).toEqual([]);
  // The first phone's create, the second's refused create, and its replace with the server's ETag.
  expect(pushedRows().filter((row) => row.newDocumentState?.id === id)).toHaveLength(3);
});

test('a rating reaches the server with its review document in the same sync', async () => {
  server.save({ id: 'n1', title: 'First', reviewData: { nextReviewDate: '2026-02-01T00:00:00.000Z' } });
  const db = await phone();
  await sync(db);
  jest.setSystemTime(new Date(2026, 2, 1, 9, 0));
  acceptIdToken('phone-id-token');

  review(db, user.id, 'n1', { next: '2026-02-01T00:00:00.000Z', last: undefined }, 'Hard', { kind: 'recall' }, schedulingSettings());
  await sync(db);

  expect(server.get('n1')?.reviewData).toEqual(getDocument(db, user.id, 'n1')?.reviewData);
  expect(server.get('n1')?.reviewData.fsrs).toBeDefined();
  expect(server.get('review-n1-2026-03-01')).toMatchObject({ contentType: 'review', noteId: 'n1', rating: 'Hard', exercise: 'recall', connectionId: null });
  expect(documentsToPush(db, user.id)).toEqual([]);
});
