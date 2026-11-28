import { createDocument, getDocument, openDatabase, searchCards, type Database } from '@memorylab/storage';
import migrations from '@memorylab/storage/migrations';
import { sql } from 'drizzle-orm';
import { migrate as expoMigrate } from 'drizzle-orm/expo-sqlite/migrator';

import { openDriver } from './nodeDriver';

type Driver = ReturnType<typeof openDriver>;

// The Expo migrator only reads the bundled migrations, so it runs on any sync driver.
const expo = (db: Driver) => db as unknown as Parameters<typeof expoMigrate>[0];

// Every phone's database so far was migrated by Drizzle's Expo migrator.
const migratedByExpo = async (name: string, count = migrations.journal.entries.length) => {
  const db = openDriver(name);
  await expoMigrate(expo(db), { ...migrations, journal: { entries: migrations.journal.entries.slice(0, count) } });
  return db;
};

const recorded = (db: Database) =>
  db.all(sql`select hash, created_at from __drizzle_migrations order by id`);

test('a database the Expo migrator brought up to date opens without migrating again and keeps its notes', async () => {
  const before = await migratedByExpo('expo-current.db');
  createDocument(before, { id: 'n1', userId: 'u1', contentType: 'note', title: 'Kept' });
  const bookkeeping = recorded(before);

  const db = await openDatabase(openDriver('expo-current.db'));

  expect(getDocument(db, 'u1', 'n1')?.title).toBe('Kept');
  expect(recorded(db)).toEqual(bookkeeping);
});

test('a database the Expo migrator left one migration behind gets the last one, keeping its notes', async () => {
  const before = await migratedByExpo('expo-behind.db', migrations.journal.entries.length - 1);
  const stored = { id: 'old', userId: 'u1', contentType: 'note', title: 'Old', content: '', flashcard: { front: 'Was ist ÄRGER?', back: '' } };
  before.run(sql`
    insert into content (user_id, id, document, content_type, deleted, archived, topic_id, next_review_date, title_lower, content_lower, pending_push)
    values ('u1', 'old', ${JSON.stringify(stored)}, 'note', 0, 0, null, null, 'old', '', 0)
  `);

  const db = await openDatabase(openDriver('expo-behind.db'));

  expect(searchCards(db, 'u1', 'ärger')).toEqual([{ note: stored, card: 'flashcard' }]);
  expect(recorded(db)).toEqual(recorded(await migratedByExpo('expo-fresh.db')));
});

test('a new database records its migrations as the Expo migrator would, so either can open it later', async () => {
  const db = await openDatabase(openDriver('new.db'));

  expect(recorded(db)).toEqual(recorded(await migratedByExpo('expo-new.db')));
  await expect(expoMigrate(expo(openDriver('new.db')), migrations)).resolves.toBeUndefined();
});
