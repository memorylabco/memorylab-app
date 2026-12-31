import { createDocument, getDocument, removeUserData } from '@memorylab/storage';
import { sql } from 'drizzle-orm';

import { databaseFiles } from './nodeDriver';

jest.mock('expo-sqlite', () => {
  const { databasePath } = require('./nodeDriver');
  return require('../test/expoSqlite').fakeExpoSqlite(databasePath);
});

// The other tests swap the phone's driver for better-sqlite3's.
const phone = require('@/storage/driver') as typeof import('./driver');

/** A launch of the app on the phone's own driver. */
async function launch() {
  let app!: typeof import('./appDatabase');
  jest.isolateModules(() => {
    jest.doMock('./driver', () => phone);
    app = require('./appDatabase');
  });
  return { db: await app.openAppDatabase(), ...app };
}

const holdsText = (name: string) => databaseFiles(name).toLowerCase().includes('quokkas sleep by day');

test('the phone’s own driver answers a raw query with its first row, or null, and leaves it finished', () => {
  const db = phone.openDriver('driver.db');

  expect(db.get(sql`select 1 as found union select 2`)).toEqual({ found: 1 });
  expect(db.get(sql`select 1 as found where 0`)).toBeNull();
  expect(db.transaction((tx) => tx.get(sql`select 3 as found`))).toEqual({ found: 3 });

  expect(() => db.run(sql`vacuum`)).not.toThrow();
});

test('on the phone’s own driver, signing out clears the account’s text from the file, and so does the next launch', async () => {
  const { db, appDatabaseName, clearFiles } = await launch();
  const write = (userId: string) => createDocument(db, { id: `n-${userId}`, userId, contentType: 'note', title: 'Old', content: 'Quokkas sleep by day. '.repeat(1500) });
  write('u-out');
  expect(holdsText(appDatabaseName)).toBe(true);

  removeUserData(db, 'u-out');
  clearFiles(db);

  expect(holdsText(appDatabaseName)).toBe(false);

  // An app closed before it could.
  write('u-cut-off');
  removeUserData(db, 'u-cut-off');
  expect(holdsText(appDatabaseName)).toBe(true);
  const next = await launch();
  expect(holdsText(appDatabaseName)).toBe(false);
  expect(getDocument(next.db, 'u-cut-off', 'n-u-cut-off')).toBeUndefined();
});
