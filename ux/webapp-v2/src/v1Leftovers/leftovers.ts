import type { ContentDocument } from '@memorylab/core';
import { replaceDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { and, eq, sql } from 'drizzle-orm';

import { keeping, laterThanHeld, place, type Held } from './keeping';
import { isOffered } from './words';

/** A note or a page v1 left in this browser, as the offer lists it. */
export type Leftover = { id: string; kind: 'note' | 'page'; title: string; deck: string | null };

const heldBy =
  (db: Database, userId: string): Held =>
  (id) =>
    db
      .select({ document: content.document })
      .from(content)
      .where(and(eq(content.userId, userId), eq(content.id, id)))
      .get()?.document;

function notHeld(db: Database, userId: string, leftovers: ContentDocument[]) {
  return leftovers.filter((doc) => isOffered(doc) && !isChosen(db, doc) && laterThanHeld(heldBy(db, userId), doc));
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
      const deck = place(heldBy(db, userId), leftovers, note.topicId, 'deck');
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
    if (chosen.has(note.id)) for (const doc of keeping(heldBy(db, userId), leftovers, note)) replaceDocument(db, userId, doc);
    db.run(sql`insert into v1_leftovers_choices (owner_id, note_id, updated_at) values (${note.userId}, ${note.id}, ${note.updatedAt})
      on conflict (owner_id, note_id) do update set updated_at = excluded.updated_at`);
  }
}
