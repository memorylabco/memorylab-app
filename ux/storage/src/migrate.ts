import type { Database } from './database';

/** The shape drizzle-kit's Expo output had, which drizzle/migrations.ts keeps. */
export type Migrations = {
  journal: { entries: { idx: number; when: number; tag: string; breakpoints: boolean }[] };
  migrations: Record<string, string>;
};

type Migration = { sql: string[]; folderMillis: number; hash: string; bps: boolean };

// Drizzle's migrators all hand the bookkeeping to the dialect, which its types keep internal.
type Internals = { dialect: { migrate(migrations: Migration[], session: unknown): void }; session: unknown };

/** Applies the migrations a database lacks, recording them as Drizzle's Expo migrator does. */
export function migrate(db: Database, { journal, migrations }: Migrations) {
  const pending = journal.entries.map((entry): Migration => {
    const query = migrations[`m${entry.idx.toString().padStart(4, '0')}`];
    if (!query) throw new Error(`Missing migration: ${entry.tag}`);
    // The Expo migrator records an empty hash, and picks what to run by each one's journal time alone.
    return { sql: query.split('--> statement-breakpoint'), bps: entry.breakpoints, folderMillis: entry.when, hash: '' };
  });
  const { dialect, session } = db as unknown as Internals;
  dialect.migrate(pending, session);
}
