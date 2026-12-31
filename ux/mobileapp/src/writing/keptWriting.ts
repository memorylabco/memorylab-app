import type { Database } from '@memorylab/storage';
import { sql } from 'drizzle-orm';

/**
 * What a person has written and not yet saved, kept on the phone as they write it. iOS can close the app at any time,
 * so each place that takes writing opens with what was left in it.
 */
export function createKeptWritingTable(db: Database) {
  db.run(
    sql`create table if not exists kept_writing (user_id text not null, place text not null, value text not null, primary key (user_id, place))`,
  );
}

export const newNotePlace = 'new-note';
export const messagePlace = 'study-ai';
export const notePlace = (noteId: string) => `note/${noteId}`;
export const revisionPlace = (noteId: string, editing: 'flashcard' | 'cloze' | 'text') => `revision/${noteId}/${editing}`;

const draftPlaces = 'study-ai-draft/';
export const draftPlace = (threadId: string, draftId: string) =>
  `${draftPlaces}${encodeURIComponent(threadId)}/${encodeURIComponent(draftId)}`;

/** Keeps what is written in a place, unless the account has left this phone or the phone has no room for it. */
export function keepWriting(db: Database, userId: string, place: string, value: string) {
  try {
    // Signing out forgets the account's first sync, and a screen can still be writing as it does.
    db.run(sql`
      insert into kept_writing (user_id, place, value)
      select ${userId}, ${place}, ${value} where exists (select 1 from first_syncs where user_id = ${userId})
      on conflict (user_id, place) do update set value = excluded.value
    `);
  } catch {
    // The writing is still on the screen.
  }
}

export function forgetWriting(db: Database, userId: string, place: string) {
  db.run(sql`delete from kept_writing where user_id = ${userId} and place = ${place}`);
}

export function forgetAllWriting(db: Database, userId: string) {
  db.run(sql`delete from kept_writing where user_id = ${userId}`);
}

/** What was left in a place, or undefined if nothing was. */
export function writingLeft<T>(db: Database, userId: string, place: string): T | undefined {
  const [row] = db.values<[string]>(sql`select value from kept_writing where user_id = ${userId} and place = ${place}`);
  return row && (JSON.parse(row[0]) as T);
}

/** The conversations with a draft left while it was being edited. */
export function threadsWithDraftsLeft(db: Database, userId: string): string[] {
  return db
    .values<[string]>(
      sql`select place from kept_writing where user_id = ${userId} and substr(place, 1, ${draftPlaces.length}) = ${draftPlaces}`,
    )
    .map(([place]) => decodeURIComponent(place.slice(draftPlaces.length).split('/')[0]));
}
