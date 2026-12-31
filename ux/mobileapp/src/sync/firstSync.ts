import type { Database } from '@memorylab/storage';
import { content, syncCheckpoints } from '@memorylab/storage/schema';
import { sql, type SQL } from 'drizzle-orm';

// Always one row, since drivers differ in how they answer a query that finds none.
const exists = (db: Database, query: SQL) => db.get<{ found: number }>(sql`select exists (${query}) as found`).found === 1;

export function createFirstSyncTable(db: Database) {
  if (exists(db, sql`select 1 from sqlite_master where type = 'table' and name = 'first_syncs'`)) return;
  db.transaction((tx) => {
    tx.run(sql`create table first_syncs (user_id text primary key)`);
    // Builds before this one recorded no first syncs, so each account they had pulled counts as synced.
    tx.run(sql`insert into first_syncs (user_id) select ${syncCheckpoints.userId} from ${syncCheckpoints}`);
  });
}

/** Records that a sync caught up with the server, and returns whether that finished the account's first sync here. */
export function finishFirstSync(db: Database, userId: string): boolean {
  return (db.run(sql`insert or ignore into first_syncs (user_id) values (${userId})`) as { changes: number }).changes > 0;
}

export function forgetFirstSync(db: Database, userId: string) {
  db.run(sql`delete from first_syncs where user_id = ${userId}`);
}

export function firstSyncFinished(db: Database, userId: string): boolean {
  return exists(db, sql`select 1 from first_syncs where user_id = ${userId}`);
}

/** How many of the account's documents this phone holds: the running count of a first sync. */
export function documentsReceived(db: Database, userId: string): number {
  return db.get<{ received: number }>(sql`select count(*) as received from ${content} where ${content.userId} = ${userId}`)
    .received;
}
