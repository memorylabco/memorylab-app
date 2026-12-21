import { connectionId } from '@memorylab/core';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { connections, noteConnections, removeConnection, saveConnection } from './connections';
import { allNotes, createNote, deleteDocument, documentsToPush, editNote, getDocument, removeUserData } from './content';
import type { Database } from './database';
import { contentServer, network, serverRequest, type ContentServer } from './test/contentServer';
import { openDatabase } from './test/nodeDatabase';
import { syncContent } from './sync';

const user = { id: 'uid-1' };

let server: ContentServer;
let opened = 0;

const at = (minute: number) => new Date(Date.parse('2026-03-01T09:00:00.000Z') + minute * 60_000);

beforeEach(() => {
  vi.useFakeTimers({ now: at(0), shouldAdvanceTime: true });
  server = contentServer(user.id);
  network.offline = false;
  network.held = undefined;
});

afterEach(() => {
  vi.useRealTimers();
});

const phone = () => openDatabase(`sync-${++opened}.db`);

const request = serverRequest(() => server);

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
    // Whether the account is new, read before the first push.
    { token: null },
    { token: null },
    { token: 'save-100' },
    { token: 'save-200' },
    { token: 'save-250' },
  ]);
});

test('a sync can ask for larger pulls, up to what the server allows', async () => {
  for (let n = 1; n <= 1200; n++) server.save({ id: `n${n}`, title: `Note ${n}` });
  const db = await phone();

  await syncContent(db, user.id, request, { pullBatchSize: 500 });

  expect(allNotes(db, user.id)).toHaveLength(1200);
  expect(server.pulls).toEqual([
    { checkpoint: { token: null }, batchSize: 1 },
    { checkpoint: { token: null }, batchSize: 500 },
    { checkpoint: { token: 'save-500' }, batchSize: 500 },
    { checkpoint: { token: 'save-1000' }, batchSize: 500 },
    { checkpoint: { token: 'save-1200' }, batchSize: 500 },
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

describe('connections between notes', () => {
  test('a connection made on one phone reaches a second phone with every field, and so does its removal', async () => {
    const first = await phone();
    const second = await phone();
    const { id } = saveConnection(first, user.id, connection);

    await sync(first);
    await sync(second);

    expect(noteConnections(second, user.id, 'spaced-repetition')).toEqual([expect.objectContaining(connection)]);
    expect(server.get(id)).toMatchObject({ ...connection, contentType: 'connection', _deleted: false });

    vi.setSystemTime(at(1));
    removeConnection(first, user.id, id);
    await sync(first);
    await sync(second);

    expect(noteConnections(second, user.id, 'spaced-repetition')).toEqual([
      expect.objectContaining({ ...connection, state: 'removed', _deleted: false }),
    ]);
    expect(server.get(id)).toMatchObject({ state: 'removed', _deleted: false });
    expect(documentsToPush(first, user.id)).toEqual([]);
  });

  test('a connection the server made reaches the phone', async () => {
    server.save({ id: connectionId('forgetting-curve', 'spaced-repetition'), contentType: 'connection', ...connection, state: 'toCheck' });
    const db = await phone();

    await sync(db);

    expect(connections(db, user.id)).toEqual([expect.objectContaining({ ...connection, state: 'toCheck' })]);
  });

  test('two phones that connect the same pair offline, each its own way round, end with one connection, the later one', async () => {
    const first = await phone();
    const second = await phone();
    vi.setSystemTime(at(1));
    saveConnection(first, user.id, { fromNoteId: 'n1', toNoteId: 'n2' });
    vi.setSystemTime(at(2));
    saveConnection(second, user.id, { fromNoteId: 'n2', toNoteId: 'n1', relation: 'prerequisite' });

    await sync(second);
    await sync(first);
    await sync(second);

    const later = { fromNoteId: 'n2', toNoteId: 'n1', relation: 'prerequisite' };
    expect(connections(first, user.id)).toEqual([expect.objectContaining(later)]);
    expect(connections(second, user.id)).toEqual([expect.objectContaining(later)]);
    expect(documentsToPush(first, user.id)).toEqual([]);
  });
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
    vi.setSystemTime(at(1));
    editNote(first, user.id, 'n1', note('Earlier edit'));
    vi.setSystemTime(at(2));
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
    vi.setSystemTime(at(1));
    editNote(second, user.id, 'n1', note('Earlier edit'));
    vi.setSystemTime(at(2));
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
    vi.setSystemTime(at(1));
    editNote(second, user.id, 'n1', note('Earlier edit'));
    vi.setSystemTime(at(2));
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
    vi.setSystemTime(at(1));
    editNote(first, user.id, 'n1', note('First phone'));
    editNote(second, user.id, 'n1', note('Second phone'));

    await sync(second);
    await sync(first);

    expect(titles(first)).toEqual(['Second phone']);
    expect(server.get('n1')).toMatchObject({ title: 'Second phone' });
  });
});

test('an edit made while a push is on its way is pushed by the next sync', async () => {
  const db = await phone();
  await sync(db);
  createNote(db, user.id, 'n1', note('Sent'));
  const release = held();

  const syncing = sync(db);
  vi.setSystemTime(at(1));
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
