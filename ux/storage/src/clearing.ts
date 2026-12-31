import { sql } from 'drizzle-orm';

import type { Database } from './database';
import { unclearedRemovals } from './schema';

/** Records that the database's file still holds the text of rows an account's removal deletes. */
export function markUncleared(db: Database) {
  db.insert(unclearedRemovals).values({ at: Date.now() }).run();
}

/**
 * Writes the database's file afresh if it can still hold the text of an account removed from it. One cut short leaves
 * the file as it was, to be tried again.
 */
export function clearRemoved(db: Database) {
  const [uncleared] = db.select().from(unclearedRemovals).limit(1).all();
  if (!uncleared) return;
  db.run(sql`vacuum`);
  db.delete(unclearedRemovals).run();
}
