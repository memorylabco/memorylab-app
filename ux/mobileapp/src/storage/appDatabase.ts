import { openDatabase, type Database } from '@memorylab/storage';

import { authConfig, productionContentApiUrl } from '@/auth/config';
import { openDriver } from './driver';

// Each content API gets its own database, and production's keeps the name installed builds already use.
function databaseName(contentApiUrl: string) {
  const { host } = new URL(contentApiUrl);
  return host === new URL(productionContentApiUrl).host ? 'memorylab.db' : `memorylab-${host.replace(/[^\w.-]/g, '_')}.db`;
}

export const appDatabaseName = databaseName(authConfig.contentApiUrl);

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
