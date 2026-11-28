import Sqlite from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { openDatabase as open } from '../database';
import * as schema from '../schema';

const directory = mkdtempSync(path.join(tmpdir(), 'memorylab-storage-'));

/** A database file in this run's own folder, on better-sqlite3, not migrated yet. */
export function openDriver(name: string) {
  return drizzle(new Sqlite(path.join(directory, name)), { schema });
}

export function openDatabase(name: string) {
  return open(openDriver(name));
}
