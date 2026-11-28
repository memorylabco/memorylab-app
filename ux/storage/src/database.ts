import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';

import migrations from '../drizzle/migrations';
import { fillLoweredColumns } from './content';
import { migrate } from './migrate';
import type * as schema from './schema';

export type Database = BaseSQLiteDatabase<'sync', unknown, typeof schema>;

/** Brings a database opened on any synchronous SQLite driver up to date. */
export function openDatabase(db: Database): Database {
  migrate(db, migrations);
  fillLoweredColumns(db);
  return db;
}
