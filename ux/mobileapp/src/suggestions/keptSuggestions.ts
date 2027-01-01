import { getDocument, textHash, type Database } from '@memorylab/storage';
import { sql } from 'drizzle-orm';

/** The deck the AI suggested for a note, or null for none, and the hash of the note's text it was asked about. */
export type Suggestion = { hash: string; deckId: string | null };

/** The AI's answers, kept on the phone alone so that a note is asked about once until its text changes. */
export function createDeckSuggestionsTable(db: Database) {
  db.run(
    sql`create table if not exists deck_suggestions (user_id text not null, note_id text not null, hash text not null, deck_id text, primary key (user_id, note_id))`,
  );
}

export function keptSuggestions(db: Database, userId: string): Map<string, Suggestion> {
  const rows = db.values<[string, string, string | null]>(sql`select note_id, hash, deck_id from deck_suggestions where user_id = ${userId}`);
  return new Map(rows.map(([noteId, hash, deckId]) => [noteId, { hash, deckId }]));
}

const asText = (value: unknown) => (typeof value === 'string' ? value : '');

/** Keeps an answer, and returns whether it is still about the note's text. A signed-out account has no notes, so none is kept for it. */
export function keepSuggestion(db: Database, userId: string, noteId: string, { hash, deckId }: Suggestion): boolean {
  const note = getDocument(db, userId, noteId);
  if (!note || textHash({ title: asText(note.title), content: asText(note.content) }) !== hash) return false;
  try {
    db.run(sql`insert or replace into deck_suggestions (user_id, note_id, hash, deck_id) values (${userId}, ${noteId}, ${hash}, ${deckId})`);
  } catch {
    // A full phone asks again the next time All notes opens.
  }
  return true;
}

export function forgetSuggestions(db: Database, userId: string) {
  db.run(sql`delete from deck_suggestions where user_id = ${userId}`);
}
