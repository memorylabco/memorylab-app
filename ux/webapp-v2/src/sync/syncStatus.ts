import type { Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { sql } from 'drizzle-orm';

export type SyncStatus = {
  /** How many of the account's documents this browser holds: the running count of a first sync. */
  received: number;
  /** Whether a sync has caught up with the server since this browser last had none of the account's content. */
  finished: boolean;
  /** How many local edits haven't reached the server. */
  unsent: number;
};

export function createSyncTables(db: Database) {
  db.run(sql`create table if not exists first_syncs (user_id text primary key)`);
}

/** Records that a sync caught up, and returns whether that finished the account's first sync. */
export function finishFirstSync(db: Database, userId: string): boolean {
  return (db.run(sql`insert or ignore into first_syncs (user_id) values (${userId})`) as { changes: number }).changes > 0;
}

export function forgetFirstSync(db: Database, userId: string) {
  db.run(sql`delete from first_syncs where user_id = ${userId}`);
}

export function syncStatus(db: Database, userId: string): SyncStatus {
  const counts = db.get<{ received: number; unsent: number }>(
    sql`select count(*) as received, coalesce(sum(${content.pendingPush}), 0) as unsent from ${content} where ${content.userId} = ${userId}`,
  );
  const finished = db.get(sql`select 1 from first_syncs where user_id = ${userId}`) !== undefined;
  return { received: counts.received, finished, unsent: counts.unsent };
}
