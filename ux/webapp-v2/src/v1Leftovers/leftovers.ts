import type { ContentDocument } from '@memorylab/core';
import { replaceDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { and, eq, sql } from 'drizzle-orm';

/** A note v1 left in this browser, as the offer lists it. */
export type LeftoverNote = { id: string; title: string; deck: string | null };

// Deleted copies too, as a deletion is an edit.
function held(db: Database, userId: string, id: string): ContentDocument | undefined {
  return db
    .select({ document: content.document })
    .from(content)
    .where(and(eq(content.userId, userId), eq(content.id, id)))
    .get()?.document;
}

const laterThanHeld = (db: Database, userId: string, copy: ContentDocument) => {
  const current = held(db, userId, copy.id);
  return !current || current.updatedAt < copy.updatedAt;
};

type Placed = { doc: ContentDocument; write: boolean };

/** Where a kept document's deck or topic comes from: v1's copy where it's later than the account's, else the account's. */
function place(db: Database, userId: string, leftovers: ContentDocument[], id: unknown, contentType: string): Placed | undefined {
  if (typeof id !== 'string') return undefined;
  const copy = leftovers.find((doc) => doc.id === id && doc.contentType === contentType);
  if (copy && laterThanHeld(db, userId, copy)) return { doc: copy, write: true };
  const current = held(db, userId, id);
  return current && !current._deleted && current.contentType === contentType ? { doc: current, write: false } : undefined;
}

/** The documents to write to keep a note, the note last, with no deck or topic where the account would have none. */
function keeping(db: Database, userId: string, leftovers: ContentDocument[], note: ContentDocument): ContentDocument[] {
  const deck = place(db, userId, leftovers, note.topicId, 'deck');
  const topic = deck?.write ? place(db, userId, leftovers, deck.doc.topicId, 'topic') : undefined;
  return [
    ...(topic?.write ? [topic.doc] : []),
    ...(deck?.write ? [{ ...deck.doc, topicId: topic ? deck.doc.topicId : null }] : []),
    { ...note, topicId: deck ? note.topicId : null },
  ];
}

function leftoverNotes(db: Database, userId: string, leftovers: ContentDocument[]) {
  return leftovers.filter((doc) => doc.contentType === 'note' && laterThanHeld(db, userId, doc));
}

const titled = (title: unknown, untitled: string) => (typeof title === 'string' && title.trim() ? title : untitled);

/**
 * The notes v1 left that the account lacks, or holds an earlier copy of, each with the deck it would be kept in. None
 * once a choice is recorded.
 */
export function v1Offer(db: Database, userId: string, leftovers: ContentDocument[]): LeftoverNote[] {
  if (v1LeftoversChosen(db)) return [];
  return leftoverNotes(db, userId, leftovers)
    .map((note) => {
      const deck = place(db, userId, leftovers, note.topicId, 'deck');
      return { id: note.id, title: titled(note.title, 'Untitled note'), deck: deck ? titled(deck.doc.title, 'Untitled deck') : null };
    })
    .sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
}

// The choice is this browser's, whoever made it, as v1's database is.
export function createV1LeftoversTables(db: Database) {
  db.run(sql`create table if not exists v1_leftovers_chosen (chosen integer primary key)`);
}

/** Whether a person has chosen, in any tab, what to keep of the notes v1 left in this browser. */
export function v1LeftoversChosen(db: Database): boolean {
  return db.get(sql`select 1 from v1_leftovers_chosen`) !== undefined;
}

/**
 * Saves the chosen notes v1 left to the account, with their decks, for the next sync to send, and records the choice.
 * Once a choice is recorded it saves nothing, and returns false.
 */
export function chooseV1Leftovers(db: Database, userId: string, leftovers: ContentDocument[], noteIds: string[]): boolean {
  if (v1LeftoversChosen(db)) return false;
  const chosen = new Set(noteIds);
  for (const note of leftoverNotes(db, userId, leftovers)) {
    if (!chosen.has(note.id)) continue;
    for (const doc of keeping(db, userId, leftovers, note)) replaceDocument(db, userId, doc);
  }
  db.run(sql`insert into v1_leftovers_chosen (chosen) values (1)`);
  return true;
}
