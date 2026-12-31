import Sqlite from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import * as schema from '@memorylab/storage/schema';

// Jest swaps this in for ./driver, because expo-sqlite is native.
const directory = mkdtempSync(path.join(tmpdir(), 'memorylab-'));

export function databasePath(name: string) {
  return path.join(directory, name);
}

export function openDriver(name: string) {
  const db = drizzle(new Sqlite(databasePath(name)), { schema });
  const get = db.get.bind(db);
  // expo-sqlite's driver answers a raw query that finds no row with null, where better-sqlite3's answers undefined.
  db.get = ((query: Parameters<typeof get>[0]) => get(query) ?? null) as typeof db.get;
  return db;
}
