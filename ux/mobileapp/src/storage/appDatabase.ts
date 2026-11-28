import { openDatabase, type Database } from '@memorylab/storage';

import { openDriver } from './driver';

export const appDatabaseName = 'memorylab.db';

async function open() {
  return openDatabase(openDriver(appDatabaseName));
}

let opening: Promise<Database> | undefined;
let opened: Database | undefined;

export function openAppDatabase(): Promise<Database> {
  opening ??= open().then((db) => (opened = db));
  return opening;
}

// The root layout renders no screen until the database has opened.
export function appDatabase(): Database {
  if (!opened) throw new Error('The database is not open yet');
  return opened;
}
