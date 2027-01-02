import { connectionId, connectionType, mergedNote, replaceNoteLinks, type ContentDocument, type SavedConnection } from '@memorylab/core';
import { and, eq } from 'drizzle-orm';

import { noteConnections, saveConnection } from './connections';
import { allNotes, amendDocument, archivedNotes, deleteDocument, getDocument, reviews, updateDocument } from './content';
import type { Database } from './database';
import { content } from './schema';

export type MergeOffer = {
  connection: SavedConnection;
  /** The older note, which a merge keeps. */
  kept: ContentDocument;
  /** The newer note, which a merge deletes. */
  merged: ContentDocument;
  /** The kept note as the merge would leave it. */
  result: ContentDocument;
};

const isLiveNote = (doc: ContentDocument | undefined): doc is ContentDocument =>
  doc?.contentType === 'note' && doc.isArchived !== true;

function offer(db: Database, userId: string, id: string): MergeOffer | undefined {
  const connection = getDocument(db, userId, id) as SavedConnection | undefined;
  if (connection?.contentType !== connectionType || connection.state !== 'toMerge') return undefined;
  const merged = getDocument(db, userId, connection.fromNoteId);
  const kept = getDocument(db, userId, connection.toNoteId);
  if (!isLiveNote(merged) || !isLiveNote(kept)) return undefined;
  return { connection, kept, merged, result: mergedNote(kept, merged) };
}

function standingOffer(db: Database, userId: string, id: string): MergeOffer {
  const found = offer(db, userId, id);
  if (!found) throw new Error(`No merge offer ${id} for this user`);
  return found;
}

/** The merge the note offers into an older note it repeats, while both notes are live and unarchived. */
export function mergeOffer(db: Database, userId: string, noteId: string): MergeOffer | undefined {
  const connection = noteConnections(db, userId, noteId).find((each) => each.state === 'toMerge' && each.fromNoteId === noteId);
  return connection && offer(db, userId, connection.id);
}

// The kept note's own connection with a note stays, unless it is the AI's and the moved one a person's.
function moveConnections(db: Database, userId: string, { connection, kept, merged }: MergeOffer) {
  for (const each of noteConnections(db, userId, merged.id)) {
    deleteDocument(db, userId, each.id);
    if (each.id === connection.id) continue;
    const moved = {
      ...each,
      fromNoteId: each.fromNoteId === merged.id ? kept.id : each.fromNoteId,
      toNoteId: each.toNoteId === merged.id ? kept.id : each.toNoteId,
    };
    const other = moved.fromNoteId === kept.id ? moved.toNoteId : moved.fromNoteId;
    const existing = getDocument(db, userId, connectionId(kept.id, other)) as SavedConnection | undefined;
    if (existing && !(each.madeBy === 'person' && existing.madeBy === 'ai')) continue;
    saveConnection(db, userId, moved);
  }
}

// Not an edit, so writing another device did in the note before it wins, and keeps its link to the merged note.
function pointLinks(db: Database, userId: string, from: string, to: string) {
  for (const note of [...allNotes(db, userId), ...archivedNotes(db, userId)]) {
    if (typeof note.content !== 'string') continue;
    const pointed = replaceNoteLinks(note.content, ({ id }, written) => (id === from ? `[[${to}${written.slice(2 + from.length)}` : written));
    if (pointed !== note.content) amendDocument(db, userId, note.id, { content: pointed });
  }
}

const looks = (note: ContentDocument) => JSON.stringify([note.title, note.content, note.tags, note.flashcard, note.cloze]);

/**
 * Merges the offer's newer note into the older note it repeats, in one write: the older note takes the newer note's
 * title, text, cards, tags, connections and the links to it, and the newer note is deleted with its reviews. Given the
 * result a person was shown, it merges only while the notes still give that result.
 */
export function mergeNotes(db: Database, userId: string, connectionId: string, shown?: ContentDocument): ContentDocument {
  return db.transaction((tx) => {
    const found = standingOffer(tx, userId, connectionId);
    const { kept, merged, result } = found;
    if (shown && looks(shown) !== looks(result)) throw new Error('The notes have changed since the merge was shown');
    const updated = updateDocument(tx, userId, kept.id, {
      content: result.content,
      tags: result.tags,
      flashcard: result.flashcard,
      cloze: result.cloze,
      draftedCard: result.draftedCard,
      mergedNotes: result.mergedNotes,
    });
    moveConnections(tx, userId, found);
    pointLinks(tx, userId, merged.id, kept.id);
    for (const review of reviews(tx, userId)) if (review.noteId === merged.id) deleteDocument(tx, userId, review.id);
    updateDocument(tx, userId, merged.id, { _deleted: true, mergedInto: kept.id });
    return updated;
  });
}

/** Declines the offer, which leaves the two notes connected as the same idea. */
export function keepBothNotes(db: Database, userId: string, connectionId: string): SavedConnection {
  return db.transaction((tx) => {
    standingOffer(tx, userId, connectionId);
    return updateDocument(tx, userId, connectionId, { state: 'applied' }) as SavedConnection;
  });
}

/** The live note a deleted note was merged into, through any later merges, so a link to it still leads somewhere. */
export function noteMergedInto(db: Database, userId: string, noteId: string): string | undefined {
  const seen = new Set<string>();
  let id = noteId;
  while (!seen.has(id)) {
    seen.add(id);
    const row = db
      .select({ document: content.document })
      .from(content)
      .where(and(eq(content.userId, userId), eq(content.id, id)))
      .get();
    if (!row) return undefined;
    if (row.document._deleted !== true) return id === noteId ? undefined : id;
    if (typeof row.document.mergedInto !== 'string') return undefined;
    id = row.document.mergedInto;
  }
  return undefined;
}
