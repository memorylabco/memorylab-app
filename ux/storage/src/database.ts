import { sql } from 'drizzle-orm';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';

import migrations from '../drizzle/migrations';
import { fillLoweredColumns } from './content';
import { migrate } from './migrate';
import type * as schema from './schema';

export type Database = BaseSQLiteDatabase<'sync', unknown, typeof schema>;

/** Whether a later release of the app has changed the database, which this one could then misread or damage. */
export function changedByLaterRelease(db: Database): boolean {
  const migrated = db.get(sql`select 1 from sqlite_master where type = 'table' and name = '__drizzle_migrations'`);
  if (!migrated) return false;
  const [[last]] = db.values<[number | null]>(sql`select max(created_at) from __drizzle_migrations`);
  return Number(last) > Math.max(...migrations.journal.entries.map((entry) => entry.when));
}

/** Brings a database opened on any synchronous SQLite driver up to date. */
export function openDatabase(db: Database): Database {
  migrate(db, migrations);
  fillLoweredColumns(db);
  return db;
}
