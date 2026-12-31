import { sql } from 'drizzle-orm';

import type { Database } from './database';

// SQLite leaves a deleted row's text in its file. The database's user_version is 0 from a removal until the file has
// been written afresh, and in a database from a release that never did so, and 1 after.

/** Whether the database's file can still hold text of an account removed from it. */
export function needsClearing(db: Database): boolean {
  return db.get<{ user_version: number }>(sql`pragma user_version`).user_version === 0;
}

export function markUncleared(db: Database) {
  db.run(sql`pragma user_version = 0`);
}

export function markCleared(db: Database) {
  db.run(sql`pragma user_version = 1`);
}

/** Writes the database's file afresh if it can still hold text of an account removed from it. */
export function clearRemoved(db: Database) {
  if (!needsClearing(db)) return;
  db.run(sql`vacuum`);
  markCleared(db);
}
