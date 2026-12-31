import { removeUserData, type Database } from '@memorylab/storage';
import { sql } from 'drizzle-orm';

import { forgetSyncs, syncStatus } from '../sync/syncStatus';

// A halted account neither syncs nor takes writes in this browser, whichever tab holds the database: a signed-out one
// until a page signs it in again, and one being deleted until each deletion under way has ended.

export function createAccountTables(db: Database) {
  db.run(sql`create table if not exists signed_out_accounts (user_id text primary key, at integer not null)`);
  db.run(sql`create table if not exists account_deletions (id text primary key, user_id text not null, at integer not null)`);
}

/** Halts an account while one deletion of it, named by `deletion`, is under way. */
export function haltAccount(db: Database, userId: string, deletion: string) {
  db.run(sql`insert or ignore into account_deletions (id, user_id, at) values (${deletion}, ${userId}, ${Date.now()})`);
}

/** Ends one deletion's halt. Returns whether that leaves the account free to sync. */
export function resumeAccount(db: Database, userId: string, deletion: string): boolean {
  db.run(sql`delete from account_deletions where id = ${deletion}`);
  return !isHalted(db, userId);
}

/**
 * Lifts the halts a sign-in sent at `since` outlasts: a sign-out from no later, and deletions from no later but those
 * in `live`, which are still under way. A sign-in still waiting for a holder when the account was signed out mustn't
 * undo that. Returns whether it lifted any.
 */
export function signInAccount(db: Database, userId: string, since: number, live: string[]): boolean {
  const changes = (result: unknown) => (result as { changes: number }).changes;
  const signedOut = changes(db.run(sql`delete from signed_out_accounts where user_id = ${userId} and at <= ${since}`));
  const abandoned = changes(
    db.run(sql`delete from account_deletions where user_id = ${userId} and at <= ${since}
      and id not in (select value from json_each(${JSON.stringify(live)}))`),
  );
  return signedOut + abandoned > 0;
}

export function isHalted(db: Database, userId: string): boolean {
  return (
    db.get(sql`select 1 from signed_out_accounts where user_id = ${userId}
      union all select 1 from account_deletions where user_id = ${userId}`) !== undefined
  );
}

/**
 * Deletes this browser's copy of an account and halts it, or with `ifSent`, deletes nothing while an edit hasn't
 * reached the server. Returns whether it deleted.
 */
export function removeAccount(db: Database, userId: string, { ifSent = false }: { ifSent?: boolean } = {}): boolean {
  if (ifSent && syncStatus(db, userId).unsent > 0) return false;
  removeUserData(db, userId);
  forgetSyncs(db, userId);
  db.run(sql`insert into signed_out_accounts (user_id, at) values (${userId}, ${Date.now()})
    on conflict (user_id) do update set at = excluded.at`);
  return true;
}

/** The accounts signed out of this browser and not signed in since. */
export function signedOutAccounts(db: Database): string[] {
  return db.all<{ userId: string }>(sql`select user_id as userId from signed_out_accounts`).map((row) => row.userId);
}

/** The account a storage write is for: every write takes its user's id first, or a document carrying it. */
export function accountOf(args: unknown[]): string | undefined {
  const [first] = args;
  if (typeof first === 'string') return first;
  const userId = (first as { userId?: unknown } | null | undefined)?.userId;
  return typeof userId === 'string' ? userId : undefined;
}
