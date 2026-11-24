import { allNotes, createNote, deleteDocument, documentsToPush, editNote, getDocument, removeUserData } from '../storage/content';
import { openDatabase, type Database } from '../storage/database';
import { review } from '../revise/revision';
import { acceptIdToken, contentServer, env, network, user, type ContentServer } from '../test/fakes';
import { syncContent } from './sync';

let server: ContentServer;
let opened = 0;

const at = (minute: number) => new Date(Date.parse('2026-03-01T09:00:00.000Z') + minute * 60_000);

beforeEach(() => {
  jest.useFakeTimers({ now: at(0), advanceTimers: true });
  server = network.server = contentServer();
  acceptIdToken('phone-id-token');
});

afterEach(() => {
  jest.useRealTimers();
});

const phone = () => openDatabase(`sync-${++opened}.db`);

// What the app's authorizedFetch sends.
function request(path: string, init: RequestInit) {
  const headers = new Headers(init.headers);
  headers.set('X-USER-AUTH', 'phone-id-token');
  return fetch(`${env.contentApiUrl}${path}`, { ...init, headers });
}

const sync = (db: Database, stopped?: () => boolean) => syncContent(db, user.id, request, { stopped });

const note = (title: string) => ({ title, content: `${title} content` });

const titles = (db: Database) => allNotes(db, user.id).map((doc) => doc.title).sort();

const pushedRows = () => server.pushes.flat();

function held() {
  let release = () => {};
  network.held = new Promise<void>((resolve) => {
    release = resolve;
  });
  return () => {
    network.held = undefined;
    release();
  };
}

test('a first sync reads every page of the server’s documents, sending back each checkpoint it was given', async () => {
  for (let n = 1; n <= 250; n++) server.save({ id: `n${n}`, title: `Note ${n}` });
  const db = await phone();

  await sync(db);

  expect(allNotes(db, user.id)).toHaveLength(250);
  expect(server.pulls.map((pull) => pull.checkpoint)).toEqual([
    { token: null },
    { token: 'save-100' },
    { token: 'save-200' },
    { token: 'save-250' },
  ]);
});

test.each([
  ['shorter', 30],
  ['longer', 150],
])('a pull keeps reading pages %s than its batch until one comes back empty', async (_, pageSize) => {
  for (let n = 1; n <= 250; n++) server.save({ id: `n${n}`, title: `Note ${n}` });
  server.pageSize = pageSize;
  const db = await phone();

  await sync(db);

  expect(allNotes(db, user.id)).toHaveLength(250);
  expect(server.pulls.at(-1)?.checkpoint).toEqual({ token: 'save-250' });
});

test('the next sync, after a restart, starts from the stored checkpoint and gets only what changed', async () => {
  server.save({ id: 'n1', title: 'First' });
  const name = `sync-${++opened}.db`;
  await sync(await openDatabase(name));
  server.save({ id: 'n2', title: 'Second' });
  server.pulls.length = 0;

  const restarted = await openDatabase(name);
  await sync(restarted);

  expect(server.pulls[0].checkpoint).toEqual({ token: 'save-1' });
  expect(titles(restarted)).toEqual(['First', 'Second']);
});

test('a pulled document is not pushed back', async () => {
  server.save({ id: 'n1', title: 'From the web' });
  const db = await phone();

  await sync(db);
  await sync(db);

  expect(titles(db)).toEqual(['From the web']);
  expect(pushedRows()).toEqual([]);
  expect(documentsToPush(db, user.id)).toEqual([]);
});

test('a document deleted on the server leaves the phone', async () => {
  server.save({ id: 'n1', title: 'Doomed' });
  const db = await phone();
  await sync(db);
  expect(titles(db)).toEqual(['Doomed']);

  server.save({ id: 'n1', _deleted: true, updatedAt: at(1).getTime() });
  await sync(db);

  expect(getDocument(db, user.id, 'n1')).toBeUndefined();
});

test('a note written on one phone reaches a second phone', async () => {
  const first = await phone();
  const second = await phone();
  createNote(first, user.id, 'n1', note('Mitochondria'));

  await sync(first);
  await sync(second);

  expect(getDocument(second, user.id, 'n1')).toMatchObject({ title: 'Mitochondria', content: 'Mitochondria content' });
  expect(documentsToPush(first, user.id)).toEqual([]);
});

test('an edit made offline stays on the phone and reaches a second phone once the first is back online', async () => {
  const first = await phone();
  const second = await phone();
  createNote(first, user.id, 'n1', note('Draft'));
  await sync(first);
  await sync(second);

  network.offline = true;
  editNote(first, user.id, 'n1', note('Written on the train'));
  await expect(sync(first)).rejects.toThrow();
  expect(documentsToPush(first, user.id).map((doc) => doc.title)).toEqual(['Written on the train']);

  network.offline = false;
  await sync(first);
  await sync(second);

  expect(titles(second)).toEqual(['Written on the train']);
  expect(documentsToPush(first, user.id)).toEqual([]);
});

test('each push of an edit sends the serverEtag of the copy the phone last saw', async () => {
  server.save({ id: 'n1', title: 'From the web' });
  const db = await phone();
  await sync(db);
  const pulled = server.get('n1')!.serverEtag;

  editNote(db, user.id, 'n1', note('Edited once'));
  await sync(db);
  const afterFirstPush = server.get('n1')!.serverEtag;
  editNote(db, user.id, 'n1', note('Edited twice'));
  await sync(db);

  expect(pushedRows().map((row) => row.assumedMasterState?.serverEtag)).toEqual([pulled, afterFirstPush]);
  expect(server.get('n1')).toMatchObject({ title: 'Edited twice' });
});

describe('two phones editing the same note offline', () => {
  async function bothHold(title: string) {
    const first = await phone();
    const second = await phone();
    server.save({ id: 'n1', title });
    await sync(first);
    await sync(second);
    return { first, second };
  }

  test('the later edit wins on both, even when it reaches the server first', async () => {
    const { first, second } = await bothHold('Original');
    jest.setSystemTime(at(1));
    editNote(first, user.id, 'n1', note('Earlier edit'));
    jest.setSystemTime(at(2));
    editNote(second, user.id, 'n1', note('Later edit'));

    await sync(second);
    await sync(first);
    await sync(second);

    expect(titles(first)).toEqual(['Later edit']);
    expect(titles(second)).toEqual(['Later edit']);
    expect(server.get('n1')).toMatchObject({ title: 'Later edit' });
    expect(documentsToPush(first, user.id)).toEqual([]);
  });

  test('the later edit wins on both when it reaches the server second', async () => {
    const { first, second } = await bothHold('Original');
    jest.setSystemTime(at(1));
    editNote(second, user.id, 'n1', note('Earlier edit'));
    jest.setSystemTime(at(2));
    editNote(first, user.id, 'n1', note('Later edit'));

    await sync(second);
    await sync(first);
    await sync(second);

    expect(titles(first)).toEqual(['Later edit']);
    expect(titles(second)).toEqual(['Later edit']);
    expect(server.get('n1')).toMatchObject({ title: 'Later edit' });
    expect(documentsToPush(first, user.id)).toEqual([]);
  });

  test('a delete later than the other phone’s edit deletes the note on both', async () => {
    const { first, second } = await bothHold('Original');
    jest.setSystemTime(at(1));
    editNote(second, user.id, 'n1', note('Earlier edit'));
    jest.setSystemTime(at(2));
    deleteDocument(first, user.id, 'n1');

    await sync(second);
    await sync(first);
    await sync(second);

    expect(titles(first)).toEqual([]);
    expect(titles(second)).toEqual([]);
    expect(server.get('n1')).toMatchObject({ _deleted: true });
  });

  test('edits made in the same millisecond keep the server’s copy, as the web does', async () => {
    const { first, second } = await bothHold('Original');
    jest.setSystemTime(at(1));
    editNote(first, user.id, 'n1', note('First phone'));
    editNote(second, user.id, 'n1', note('Second phone'));

    await sync(second);
    await sync(first);

    expect(titles(first)).toEqual(['Second phone']);
    expect(server.get('n1')).toMatchObject({ title: 'Second phone' });
  });
});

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

  review(first, user.id, 'n1', 'Easy');
  jest.advanceTimersByTime(60_000);
  review(second, user.id, 'n2', 'Easy');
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

test('an edit made while a push is on its way is pushed by the next sync', async () => {
  const db = await phone();
  createNote(db, user.id, 'n1', note('Sent'));
  const release = held();

  const syncing = sync(db);
  jest.setSystemTime(at(1));
  editNote(db, user.id, 'n1', note('Typed while sending'));
  release();
  await syncing;

  expect(server.get('n1')).toMatchObject({ title: 'Sent' });
  expect(titles(db)).toEqual(['Typed while sending']);
  expect(documentsToPush(db, user.id).map((doc) => doc.title)).toEqual(['Typed while sending']);

  await sync(db);

  expect(server.get('n1')).toMatchObject({ title: 'Typed while sending' });
  expect(documentsToPush(db, user.id)).toEqual([]);
});

test('a sync stopped while waiting for the server writes nothing to the phone', async () => {
  server.save({ id: 'n1', title: 'From the web' });
  const db = await phone();
  let stopped = false;
  const release = held();

  const syncing = sync(db, () => stopped);
  removeUserData(db, user.id);
  stopped = true;
  release();
  await syncing;

  expect(titles(db)).toEqual([]);
  stopped = false;
  await sync(db);
  expect(titles(db)).toEqual(['From the web']);
});
