import { createDocument, documentsToPush, getDocument, openDatabase, storePull, type Database } from '@memorylab/storage';
import migrations from '@memorylab/storage/migrations';
import { content } from '@memorylab/storage/schema';
import { eq } from 'drizzle-orm';

import { finishFirstSync, firstSyncFinished } from '../sync/firstSync';

import { env } from '../test/fakes';
import * as driver from './nodeDriver';

const production = 'https://sync.memorylab.co/api';
const staging = 'https://sync.staging.memorylab.co/api';

// A later version of the app changes the database, as each migration does.
const laterMigrations = (() => {
  const { entries } = migrations.journal;
  const last = entries[entries.length - 1];
  const entry = { ...last, idx: last.idx + 1, when: last.when + 1000, tag: 'later' };
  return {
    __esModule: true,
    default: {
      journal: { ...migrations.journal, entries: [...entries, entry] },
      migrations: { ...migrations.migrations, [`m${String(entry.idx).padStart(4, '0')}`]: 'ALTER TABLE `content` ADD `later` text;' },
    },
  };
})();

// Each launch runs a bundle built for one content API, as an EAS update that changes the address delivers.
function launch(contentApiUrl: string, { later = false } = {}): Promise<Database> {
  process.env.EXPO_PUBLIC_CONTENT_API_URL = contentApiUrl;
  let opened!: Promise<Database>;
  jest.isolateModules(() => {
    // The database files outlive a launch, as they do on the phone.
    jest.doMock('./driver', () => driver);
    if (later) jest.doMock('@memorylab/storage/migrations', () => laterMigrations);
    else jest.dontMock('@memorylab/storage/migrations');
    opened = require('./appDatabase').openAppDatabase();
  });
  return opened;
}

function fileFor(contentApiUrl: string): string {
  process.env.EXPO_PUBLIC_CONTENT_API_URL = contentApiUrl;
  let name!: string;
  jest.isolateModules(() => {
    name = require('./appDatabase').appDatabaseName;
  });
  return name;
}

const pulledOnce = (db: Database, userId: string) => storePull(db, userId, [], { token: 'save-1' });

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

test('an account a build without first syncs had already synced opens as synced, and one it never synced does not', async () => {
  const api = 'https://sync.before-first-syncs.example/api';
  pulledOnce(await openDatabase(driver.openDriver(fileFor(api))), 'u-synced-before');

  const db = await launch(api);

  expect(firstSyncFinished(db, 'u-synced-before')).toBe(true);
  expect(firstSyncFinished(db, 'u-never-synced')).toBe(false);
});

test('an account part way through its first sync at the last launch is still not synced at the next', async () => {
  const api = 'https://sync.part-way.example/api';
  pulledOnce(await launch(api), 'u-part-way');

  const db = await launch(api);

  expect(firstSyncFinished(db, 'u-part-way')).toBe(false);
});

test('an account whose first sync finished is still synced at the next launch', async () => {
  const api = 'https://sync.finished.example/api';
  finishFirstSync(await launch(api), 'u-finished');

  const db = await launch(api);

  expect(firstSyncFinished(db, 'u-finished')).toBe(true);
});

test('opening the app clears the text of an account that signed out before the phone cleared its files', async () => {
  const api = 'https://signed-out-before.example/api';
  const before = await openDatabase(driver.openDriver(fileFor(api)));
  note(before, 'u-stays', 'still here');
  createDocument(before, { id: 'n1', userId: 'u-left', contentType: 'note', title: 'Old', content: 'Quokkas sleep by day. '.repeat(1500) });
  before.delete(content).where(eq(content.userId, 'u-left')).run();
  const holdsText = () => driver.databaseFiles(fileFor(api)).toLowerCase().includes('quokkas sleep by day');
  expect(holdsText()).toBe(true);

  const db = await launch(api);

  expect(holdsText()).toBe(false);
  expect(getDocument(db, 'u-stays', 'still here')?.title).toBe('still here');
});

test('a database a later version changed is left as it is, and opens with its notes and unsent edits once that version is back', async () => {
  const api = 'https://later-version.example/api';
  note(await launch(api, { later: true }), 'u-later', 'unsent');
  const files = driver.databaseFiles(fileFor(api));

  await expect(launch(api)).rejects.toThrow('A later version of Memory Lab has changed this database');

  expect(driver.databaseFiles(fileFor(api)) === files).toBe(true);
  const db = await launch(api, { later: true });
  expect(getDocument(db, 'u-later', 'unsent')?.title).toBe('unsent');
  expect(pushIds(db, 'u-later')).toEqual(['unsent']);
});
