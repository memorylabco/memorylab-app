import type { Database } from '@memorylab/storage';
import { sql } from 'drizzle-orm';

import type { Call } from './protocol';

const hour = 60 * 60 * 1000;
const day = 24 * hour;

// A write is applied only this long after it was first sent, and its record is kept for longer.
const lifeMs = hour;
const keptLifeMs = 30 * day;
const resultMs = 2 * hour;
const recordMs = 31 * day;

/** Makes the record of the writes applied, and drops from it what no write sent again can ask for. */
export function openAppliedWrites(db: Database, now = Date.now()) {
  db.run(sql`create table if not exists applied_writes (id text primary key, result text not null, at integer not null)`);
  db.run(sql`delete from applied_writes where at < ${now - recordMs}`);
  // A result can hold a whole note, and only the page that first sent a write reads its result.
  db.run(sql`update applied_writes set result = 'null' where at < ${now - resultMs} and result <> 'null'`);
}

/** Applies a write and records its result, in one transaction. One applied before gives its recorded result instead. */
export function applyOnce(db: Database, call: Call, write: (tx: Database) => unknown, now = Date.now()): unknown {
  return db.transaction((transaction) => {
    const tx = transaction as unknown as Database;
    const prior = tx.get<{ result: string; at: number }>(sql`select result, at from applied_writes where id = ${call.id}`);
    // Past then its result may be gone, which only a write kept through a reload, whose result nothing reads, can do without.
    if (prior && (call.kept || prior.at >= now - resultMs)) return JSON.parse(prior.result);
    // Its record, had it been applied, may be gone.
    if (prior || now - call.sentAt > (call.kept ? keptLifeMs : lifeMs)) {
      throw new Error('This write is too old to apply. Read again, and write it again.');
    }
    const result = write(tx);
    tx.run(sql`insert into applied_writes (id, result, at) values (${call.id}, ${JSON.stringify(result)}, ${now})`);
    return result;
  });
}
