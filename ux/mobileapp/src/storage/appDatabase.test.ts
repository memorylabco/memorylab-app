import { createDocument, documentsToPush, getDocument, openDatabase, type Database } from '@memorylab/storage';

import { env } from '../test/fakes';
import * as driver from './nodeDriver';

const production = 'https://sync.memorylab.co/api';
const staging = 'https://sync.staging.memorylab.co/api';

// Each launch runs a bundle built for one content API, as an EAS update that changes the address delivers.
function launch(contentApiUrl: string): Promise<Database> {
  process.env.EXPO_PUBLIC_CONTENT_API_URL = contentApiUrl;
  let opened!: Promise<Database>;
  jest.isolateModules(() => {
    // The database files outlive a launch, as they do on the phone.
    jest.doMock('./driver', () => driver);
    opened = require('./appDatabase').openAppDatabase();
  });
  return opened;
}

const note = (db: Database, userId: string, id: string) =>
  createDocument(db, { id, userId, contentType: 'note', title: id, content: '' });

const pushIds = (db: Database, userId: string) => documentsToPush(db, userId).map((doc) => doc.id);

afterEach(() => {
  process.env.EXPO_PUBLIC_CONTENT_API_URL = env.contentApiUrl;
});

test("a build on production's content API opens the database installed builds already keep", async () => {
  note(await openDatabase(driver.openDriver('memorylab.db')), 'u-installed', 'kept');

  const db = await launch(production);

  expect(getDocument(db, 'u-installed', 'kept')?.title).toBe('kept');
});

test("a build pointed at staging shows none of production's notes and sends none of its unsent edits", async () => {
  note(await launch(production), 'u-to-staging', 'unsent on production');

  const db = await launch(staging);

  expect(getDocument(db, 'u-to-staging', 'unsent on production')).toBeUndefined();
  expect(pushIds(db, 'u-to-staging')).toEqual([]);
});

test("a build pointed back at production has production's notes and unsent edits, and nothing from staging", async () => {
  note(await launch(production), 'u-and-back', 'unsent on production');
  note(await launch(staging), 'u-and-back', 'written on staging');

  const db = await launch(production);

  expect(getDocument(db, 'u-and-back', 'written on staging')).toBeUndefined();
  expect(pushIds(db, 'u-and-back')).toEqual(['unsent on production']);
});

test('two content APIs on one host keep their notes apart', async () => {
  note(await launch('http://192.168.1.5:7072/api'), 'u-one-host', 'on the first');

  const db = await launch('http://192.168.1.5:7072/rehearsal/api');

  expect(getDocument(db, 'u-one-host', 'on the first')).toBeUndefined();
  expect(pushIds(db, 'u-one-host')).toEqual([]);
});

test("a path below production's host is a content API of its own", async () => {
  note(await launch(production), 'u-below', 'unsent on production');

  const db = await launch('https://sync.memorylab.co/rehearsal/api');

  expect(pushIds(db, 'u-below')).toEqual([]);
});
