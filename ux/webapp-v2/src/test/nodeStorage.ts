import { openDatabase, type Database } from '@memorylab/storage';
import * as schema from '@memorylab/storage/schema';
import Sqlite from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';

import { reads, writes } from '../storage/calls';
import type { Storage } from '../storage/storage';

type StorageFunction = (db: Database, ...args: unknown[]) => unknown;

/**
 * Stands in for the storage worker, which needs a browser: it runs the same storage functions by name on
 * better-sqlite3, each write in its own transaction, and clones what crosses as a message between threads would.
 */
export function nodeStorage() {
  const db = openDatabase(drizzle(new Sqlite(':memory:'), { schema }) as unknown as Database);

  function call(name: string, args: unknown[]) {
    const sent = structuredClone(args);
    if (Object.hasOwn(reads, name)) return structuredClone((reads[name as keyof typeof reads] as StorageFunction)(db, ...sent));
    if (!Object.hasOwn(writes, name)) throw new Error(`No storage function ${name}`);
    const write = writes[name as keyof typeof writes] as StorageFunction;
    return structuredClone(db.transaction((tx) => write(tx as unknown as Database, ...sent)) ?? null);
  }

  const storage: Pick<Storage, 'read' | 'write'> = {
    read: async (name, ...args) => call(name, args) as never,
    write: async (name, ...args) => call(name, args) as never,
  };
  return { db, storage };
}
