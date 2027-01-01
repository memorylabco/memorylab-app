import type { ContentDocument } from '@memorylab/core';
import { replaceDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { and, eq, sql } from 'drizzle-orm';

import { isOffered } from './words';

/** A note or a page v1 left in this browser, as the offer lists it. */
export type Leftover = { id: string; kind: 'note' | 'page'; title: string; deck: string | null };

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

/** The documents to write to keep a note or a page, itself last, with no deck or topic where the account would have none. */
function keeping(db: Database, userId: string, leftovers: ContentDocument[], note: ContentDocument): ContentDocument[] {
  if (note.contentType === 'page') {
    const topic = place(db, userId, leftovers, note.topicId, 'topic');
    return [...(topic?.write ? [topic.doc] : []), { ...note, topicId: topic ? note.topicId : null }];
  }
  const deck = place(db, userId, leftovers, note.topicId, 'deck');
  const topic = deck?.write ? place(db, userId, leftovers, deck.doc.topicId, 'topic') : undefined;
  return [
    ...(topic?.write ? [topic.doc] : []),
    ...(deck?.write ? [{ ...deck.doc, topicId: topic ? deck.doc.topicId : null }] : []),
    { ...note, topicId: deck ? note.topicId : null },
  ];
}

function notHeld(db: Database, userId: string, leftovers: ContentDocument[]) {
  return leftovers.filter((doc) => isOffered(doc) && !isChosen(db, doc) && laterThanHeld(db, userId, doc));
}

const titled = (title: unknown, untitled: string) => (typeof title === 'string' && title.trim() ? title : untitled);

/**
 * The notes and pages v1 left that the account lacks, or holds an earlier copy of, each with the deck it would be kept in. It
 * leaves out those the person has already chosen about.
 */
export function v1Offer(db: Database, userId: string, leftovers: ContentDocument[]): Leftover[] {
  return notHeld(db, userId, leftovers)
    .map((note): Leftover => {
      if (note.contentType === 'page') return { id: note.id, kind: 'page', title: titled(note.title, 'Untitled page'), deck: null };
      const deck = place(db, userId, leftovers, note.topicId, 'deck');
      return { id: note.id, kind: 'note', title: titled(note.title, 'Untitled note'), deck: deck ? titled(deck.doc.title, 'Untitled deck') : null };
    })
    .sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
}

// Kept by who wrote each note in v1, so a guest's is chosen about once whoever signs in, and as the note was then, as a tab
// with v1 open can write it again.
export function createV1LeftoversTables(db: Database) {
  db.run(sql`create table if not exists v1_leftovers_choices
    (owner_id text not null, note_id text not null, updated_at integer not null, primary key (owner_id, note_id))`);
}

const isChosen = (db: Database, { userId, id, updatedAt }: ContentDocument) =>
  db.get(sql`select 1 from v1_leftovers_choices where owner_id = ${userId} and note_id = ${id} and updated_at = ${updatedAt}`) !== undefined;

/**
 * Saves the chosen notes and pages v1 left to the account, with their decks and topics, for the next sync to send, and records the choice
 * about them all. It saves none already chosen about, as in another tab.
 */
export function chooseV1Leftovers(db: Database, userId: string, leftovers: ContentDocument[], ids: string[]): void {
  const chosen = new Set(ids);
  for (const note of notHeld(db, userId, leftovers)) {
    if (chosen.has(note.id)) for (const doc of keeping(db, userId, leftovers, note)) replaceDocument(db, userId, doc);
    db.run(sql`insert into v1_leftovers_choices (owner_id, note_id, updated_at) values (${note.userId}, ${note.id}, ${note.updatedAt})
      on conflict (owner_id, note_id) do update set updated_at = excluded.updated_at`);
  }
}
