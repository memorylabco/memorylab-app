import { connection, connectionType, type ConnectionFields, type ContentDocument, type SavedConnection } from '@memorylab/core';
import { and, eq, or, sql, type SQL } from 'drizzle-orm';

import { getDocument, notesWithIds, putDocument, updateDocument } from './content';
import type { Database } from './database';
import { content } from './schema';

function stored(db: Database, userId: string, ...conditions: SQL[]): SavedConnection[] {
  return db
    .select({ document: content.document })
    .from(content)
    .where(and(eq(content.userId, userId), eq(content.contentType, connectionType), eq(content.deleted, false), ...conditions))
    .all()
    .map((row) => row.document as SavedConnection);
}

/** Writes the connection between two notes, replacing the one the pair already has, even a removed one. */
export function saveConnection(db: Database, userId: string, fields: ConnectionFields): SavedConnection {
  return putDocument(db, connection(userId, fields)) as SavedConnection;
}

export function removeConnection(db: Database, userId: string, id: string): SavedConnection {
  if (getDocument(db, userId, id)?.contentType !== connectionType) throw new Error(`No connection ${id} for this user`);
  return updateDocument(db, userId, id, { state: 'removed' }) as SavedConnection;
}

/** Every connection, in every state. */
export function connections(db: Database, userId: string): SavedConnection[] {
  return stored(db, userId);
}

/** The connections either end of which is the note, in every state. */
export function noteConnections(db: Database, userId: string, noteId: string): SavedConnection[] {
  const end = (field: string) => eq(sql`json_extract(${content.document}, ${`$.${field}`})`, noteId);
  return stored(db, userId, or(end('fromNoteId'), end('toNoteId'))!);
}

const titled = (note: ContentDocument) => (typeof note.title === 'string' && note.title.trim() ? note.title : 'Untitled note');

export type ListedConnection = SavedConnection & {
  /** The note at the other end. */
  noteId: string;
  title: string;
};

/** The note's applied connections whose other note is live and not archived, with that note, by its title. */
export function listedConnections(db: Database, userId: string, noteId: string): ListedConnection[] {
  const applied = noteConnections(db, userId, noteId).filter((each) => each.state === 'applied');
  const others = applied.map((each) => (each.fromNoteId === noteId ? each.toNoteId : each.fromNoteId));
  const notes = new Map(notesWithIds(db, userId, others).map((note) => [note.id, note]));
  return applied
    .flatMap((each, i) => {
      const note = notes.get(others[i]!);
      return note ? [{ ...each, noteId: note.id, title: titled(note) }] : [];
    })
    .sort((a, b) => a.title.localeCompare(b.title));
}

export type ConnectionCandidate = { id: string; title: string };

/**
 * Those of the notes `ids` names, in its order, that the note can be connected to: live and not archived, and neither
 * the note itself nor a note listed among its connections.
 */
export function connectionCandidates(db: Database, userId: string, noteId: string, ids: string[]): ConnectionCandidate[] {
  const taken = new Set([noteId, ...listedConnections(db, userId, noteId).map((each) => each.noteId)]);
  const notes = new Map(notesWithIds(db, userId, ids).map((note) => [note.id, note]));
  const candidates = new Map<string, ConnectionCandidate>();
  for (const id of ids) {
    const note = notes.get(id);
    if (note && !taken.has(id) && !candidates.has(id)) candidates.set(id, { id, title: titled(note) });
  }
  return [...candidates.values()];
}
