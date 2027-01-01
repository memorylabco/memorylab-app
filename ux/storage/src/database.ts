import { sql } from 'drizzle-orm';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';

import migrations from '../drizzle/migrations';
import { fillLoweredColumns } from './content';
import { migrate } from './migrate';
import type * as schema from './schema';

export type Database = BaseSQLiteDatabase<'sync', unknown, typeof schema>;

const newestChange = Math.max(...migrations.journal.entries.map((entry) => entry.when));

/** When the last change made to the database was written, or 0 for a database with none. */
function lastChange(db: Database): number {
  const migrated = db.get(sql`select 1 from sqlite_master where type = 'table' and name = '__drizzle_migrations'`);
  if (!migrated) return 0;
  const [[last]] = db.values<[number | null]>(sql`select max(created_at) from __drizzle_migrations`);
  return Number(last);
}

/** Whether a later release of the app has changed the database, which this one could then misread or damage. */
export const changedByLaterRelease = (db: Database): boolean => lastChange(db) > newestChange;

/** Whether opening the database will change it, so that no earlier release can open it again. */
export const lacksChanges = (db: Database): boolean => lastChange(db) < newestChange;

/** Brings a database opened on any synchronous SQLite driver up to date. */
export function openDatabase(db: Database): Database {
  migrate(db, migrations);
  fillLoweredColumns(db);
  return db;
}
