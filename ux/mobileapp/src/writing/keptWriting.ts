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

const draftPlaces = 'study-ai-draft/';
export const draftPlace = (threadId: string, draftId: string) =>
  `${draftPlaces}${encodeURIComponent(threadId)}/${encodeURIComponent(draftId)}`;

/** Where a note being made from an answer is kept, by the answer's place in its conversation. */
export const answerNotePlace = (threadId: string, at: number) => draftPlace(threadId, `answer/${at}`);

const answerPlaces = 'study-ai-answer/';
const answersIn = (threadId: string) => `${answerPlaces}${encodeURIComponent(threadId)}/`;
/** Where an answer to a question Study AI waits on is kept, or edits to the changes it waits on. */
export const answerPlace = (threadId: string, questionId: string) => `${answersIn(threadId)}${encodeURIComponent(questionId)}`;

/** Forgets the answers half-written in a conversation, but for that to the question or changes it waits on, if any. */
export function forgetOldAnswers(db: Database, userId: string, threadId: string, questionId: string | undefined) {
  const start = answersIn(threadId);
  const kept = questionId === undefined ? '' : answerPlace(threadId, questionId);
  db.run(sql`delete from kept_writing where user_id = ${userId} and substr(place, 1, ${start.length}) = ${start} and place <> ${kept}`);
}

/** Keeps what is written in a place, unless the phone has no room for it. */
export function keepWriting(db: Database, userId: string, place: string, value: string) {
  try {
    db.run(sql`insert or replace into kept_writing (user_id, place, value) values (${userId}, ${place}, ${value})`);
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

/** Keeps what is left to write in a place once the rest of it is saved, or forgets the place if nothing is. */
export function keepRest(db: Database, userId: string, place: string, rest: object | null) {
  if (rest) keepWriting(db, userId, place, JSON.stringify(rest));
  else forgetWriting(db, userId, place);
}

/** What was left in a place, or undefined if nothing was. */
export function writingLeft<T>(db: Database, userId: string, place: string): T | undefined {
  const [row] = db.values<[string]>(sql`select value from kept_writing where user_id = ${userId} and place = ${place}`);
  return row && (JSON.parse(row[0]) as T);
}

/** The conversations with a draft left while it was being edited, then those with an answer left half-written. */
export function threadsWithWritingLeft(db: Database, userId: string): string[] {
  return [draftPlaces, answerPlaces].flatMap((places) =>
    db
      .values<[string]>(sql`select place from kept_writing where user_id = ${userId} and substr(place, 1, ${places.length}) = ${places}`)
      .map(([place]) => decodeURIComponent(place.slice(places.length).split('/')[0])),
  );
}
