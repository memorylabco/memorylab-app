import Sqlite from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import * as schema from '@memorylab/storage/schema';

// Jest swaps this in for ./driver, because expo-sqlite is native.
const directory = mkdtempSync(path.join(tmpdir(), 'memorylab-'));

export function databasePath(name: string) {
  return path.join(directory, name);
}

/** What a database's file, journal and write-ahead log hold, as text. */
export function databaseFiles(name: string) {
  const files = readdirSync(directory).filter((file) => file.startsWith(name));
  return files.map((file) => readFileSync(databasePath(file), 'latin1')).join('');
}

export function openDriver(name: string) {
  const db = drizzle(new Sqlite(databasePath(name)), { schema });
  const get = db.get.bind(db);
  // expo-sqlite's driver answers a raw query that finds no row with null, where better-sqlite3's answers undefined.
  db.get = ((query: Parameters<typeof get>[0]) => get(query) ?? null) as typeof db.get;
  return db;
}
