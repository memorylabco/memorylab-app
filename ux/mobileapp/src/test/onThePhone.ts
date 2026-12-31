import type { Database } from '@memorylab/storage';
import { sql } from 'drizzle-orm';
import { waitFor } from 'expo-router/testing-library';

/** Everything the phone's database holds, whichever table it is in. */
export function onThePhone(db: Database) {
  const tables = db.values<[string]>(sql`select name from sqlite_master where type = 'table' and name not like 'sqlite_%'`);
  return JSON.stringify(tables.map(([name]) => db.values(sql.raw(`select * from "${name}"`))));
}

/** Waits for text typed in the note's editor, which reaches the app from its web view, to be on the phone. */
export const reachesThePhone = (db: Database, text: string) =>
  waitFor(
    () => {
      if (!onThePhone(db).includes(text)) throw new Error(`“${text}” isn’t on the phone`);
    },
    { timeout: 10_000 },
  );
