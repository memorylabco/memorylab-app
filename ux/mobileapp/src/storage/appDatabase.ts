import { changedByLaterRelease, clearRemoved, openDatabase, type Database } from '@memorylab/storage';

import { authConfig, productionContentApiUrl } from '@/auth/config';
import { createDeckSuggestionsTable } from '@/suggestions/keptSuggestions';
import { createFirstSyncTable } from '@/sync/firstSync';
import { createKeptWritingTable } from '@/writing/keptWriting';
import { openDriver } from './driver';

const withoutTrailingSlash = (url: string) => url.replace(/\/+$/, '');

// Each content API address gets its own database, and production's keeps the name installed builds already use.
function databaseName(contentApiUrl: string) {
  const address = withoutTrailingSlash(contentApiUrl);
  if (address === withoutTrailingSlash(productionContentApiUrl)) return 'memorylab.db';
  // Every escape is `_` and four hex digits, so two addresses never share a name.
  const escaped = address.replace(/[^A-Za-z0-9.-]/g, (char) => `_${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
  return `memorylab-${escaped}.db`;
}

export const appDatabaseName = databaseName(authConfig.contentApiUrl);

/** Clears removed accounts' text from the database's file, or leaves it for the next launch where the phone can't. */
export function clearFiles(db: Database) {
  try {
    clearRemoved(db);
  } catch {
    // A full phone has no room to write the file afresh.
  }
}

/** The database can only be opened by a later version of the app, which an update from before it can follow. */
export class ChangedByLaterVersion extends Error {
  constructor() {
    super('A later version of Memory Lab has changed this database');
    this.name = 'ChangedByLaterVersion';
  }
}

async function open() {
  const driver = openDriver(appDatabaseName);
  if (changedByLaterRelease(driver)) throw new ChangedByLaterVersion();
  const db = openDatabase(driver);
  createFirstSyncTable(db);
  createKeptWritingTable(db);
  createDeckSuggestionsTable(db);
  clearFiles(db);
  return db;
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
