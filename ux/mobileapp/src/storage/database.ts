import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import { migrate } from 'drizzle-orm/expo-sqlite/migrator';

import migrations from '../../drizzle/migrations';
import { fillLoweredColumns } from './content';
import { openDriver } from './driver';
import type * as schema from './schema';

export type Database = BaseSQLiteDatabase<'sync', unknown, typeof schema>;

export const appDatabaseName = 'memorylab.db';

export async function openDatabase(name: string): Promise<Database> {
  const db = openDriver(name);
  // The Expo migrator only reads the bundled migrations, so it runs on any sync driver.
  await migrate(db as Parameters<typeof migrate>[0], migrations);
  fillLoweredColumns(db);
  return db;
}

let opening: Promise<Database> | undefined;
let opened: Database | undefined;

export function openAppDatabase(): Promise<Database> {
  opening ??= openDatabase(appDatabaseName).then((db) => (opened = db));
  return opening;
}

// The root layout renders no screen until the database has opened.
export function appDatabase(): Database {
  if (!opened) throw new Error('The database is not open yet');
  return opened;
}
