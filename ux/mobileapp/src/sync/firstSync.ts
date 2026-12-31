import type { Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { sql } from 'drizzle-orm';

export function createFirstSyncTable(db: Database) {
  db.run(sql`create table if not exists first_syncs (user_id text primary key)`);
}

/** Records that a sync caught up with the server, and returns whether that finished the account's first sync here. */
export function finishFirstSync(db: Database, userId: string): boolean {
  return (db.run(sql`insert or ignore into first_syncs (user_id) values (${userId})`) as { changes: number }).changes > 0;
}

export function forgetFirstSync(db: Database, userId: string) {
  db.run(sql`delete from first_syncs where user_id = ${userId}`);
}

export function firstSyncFinished(db: Database, userId: string): boolean {
  return db.get(sql`select 1 from first_syncs where user_id = ${userId}`) !== undefined;
}

/** How many of the account's documents this phone holds: the running count of a first sync. */
export function documentsReceived(db: Database, userId: string): number {
  return db.get<{ received: number }>(sql`select count(*) as received from ${content} where ${content.userId} = ${userId}`)
    .received;
}
