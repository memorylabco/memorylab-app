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
  /** Whether every sync has failed for long enough to say so. */
  failing: boolean;
};

export function createSyncTables(db: Database) {
  db.run(sql`create table if not exists first_syncs (user_id text primary key)`);
  db.run(sql`create table if not exists sync_failures (user_id text primary key, since integer not null, last integer not null, failing integer not null)`);
}

/** Records that a sync caught up, and returns whether that finished the account's first sync. */
export function finishFirstSync(db: Database, userId: string): boolean {
  return (db.run(sql`insert or ignore into first_syncs (user_id) values (${userId})`) as { changes: number }).changes > 0;
}

// A sync gets nowhere for this much longer than its requests may take only with no tab open or the computer asleep.
const gapMs = 10 * 60_000;

/**
 * Records a sync that failed, having got nowhere since `gotNowhereSince`, with a request that could take `longestWaitMs`. It returns when the syncs began to fail, and whether
 * this one changed what `syncStatus` calls failing, which they are once they have failed for `failingAfterMs`.
 */
export function syncFailed(db: Database, userId: string, gotNowhereSince: number, longestWaitMs: number, failingAfterMs: number): { since: number; changed: boolean } {
  const before = syncsFail(db, userId);
  const now = Date.now();
  const since = now - gotNowhereSince > longestWaitMs + gapMs ? now : gotNowhereSince;
  db.run(sql`delete from sync_failures where user_id = ${userId} and last < ${since - gapMs}`);
  db.run(sql`
    insert into sync_failures (user_id, since, last, failing) values (${userId}, ${since}, ${now}, 0)
    on conflict (user_id) do update set last = excluded.last
  `);
  db.run(sql`update sync_failures set failing = 1 where user_id = ${userId} and since <= ${now - failingAfterMs}`);
  const first = db.get<{ since: number }>(sql`select since from sync_failures where user_id = ${userId}`);
  return { since: first.since, changed: syncsFail(db, userId) !== before };
}

const syncsFail = (db: Database, userId: string) =>
  db.get(sql`select 1 from sync_failures where user_id = ${userId} and failing = 1`) !== undefined;

/** Forgets the syncs that failed, and returns whether there were any. */
export function clearSyncFailures(db: Database, userId: string): boolean {
  return (db.run(sql`delete from sync_failures where user_id = ${userId}`) as { changes: number }).changes > 0;
}

export function forgetSyncs(db: Database, userId: string) {
  db.run(sql`delete from first_syncs where user_id = ${userId}`);
  clearSyncFailures(db, userId);
}

export function syncStatus(db: Database, userId: string): SyncStatus {
  const counts = db.get<{ received: number; unsent: number }>(
    sql`select count(*) as received, coalesce(sum(${content.pendingPush}), 0) as unsent from ${content} where ${content.userId} = ${userId}`,
  );
  const finished = db.get(sql`select 1 from first_syncs where user_id = ${userId}`) !== undefined;
  return { received: counts.received, finished, unsent: counts.unsent, failing: syncsFail(db, userId) };
}
