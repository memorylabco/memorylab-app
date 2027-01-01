import {
  connection,
  connectionType,
  sourceOf,
  type ConnectionFields,
  type ContentDocument,
  type SavedConnection,
} from '@memorylab/core';
import { and, eq, inArray, or, sql, type SQL } from 'drizzle-orm';

import { deleteDocument, getDocument, notesWithIds, putDocument, updateDocument } from './content';
import type { Database } from './database';
import { content } from './schema';

function read(db: Database, userId: string, deleted: boolean, ...conditions: SQL[]): SavedConnection[] {
  return db
    .select({ document: content.document })
    .from(content)
    .where(and(eq(content.userId, userId), eq(content.contentType, connectionType), eq(content.deleted, deleted), ...conditions))
    .all()
    .map((row) => row.document as SavedConnection);
}

const stored = (db: Database, userId: string, ...conditions: SQL[]) => read(db, userId, false, ...conditions);

/** Writes the connection between two notes, replacing the one the pair already has, even a removed one. */
export function saveConnection(db: Database, userId: string, fields: ConnectionFields): SavedConnection {
  return putDocument(db, connection(userId, fields)) as SavedConnection;
}

export function removeConnection(db: Database, userId: string, id: string): SavedConnection {
  if (getDocument(db, userId, id)?.contentType !== connectionType) throw new Error(`No connection ${id} for this user`);
  return updateDocument(db, userId, id, { state: 'removed' }) as SavedConnection;
}

/** Puts a removed connection back as an applied one, with the rest of it as it was. */
export function restoreConnection(db: Database, userId: string, id: string): SavedConnection {
  if (getDocument(db, userId, id)?.contentType !== connectionType) throw new Error(`No connection ${id} for this user`);
  return updateDocument(db, userId, id, { state: 'applied' }) as SavedConnection;
}

/** Every connection, in every state. */
export function connections(db: Database, userId: string): SavedConnection[] {
  return stored(db, userId);
}

function hasEnd(noteId: string): SQL {
  const end = (field: string) => eq(sql`json_extract(${content.document}, ${`$.${field}`})`, noteId);
  return or(end('fromNoteId'), end('toNoteId'))!;
}

/** The connections either end of which is the note, in every state. */
export function noteConnections(db: Database, userId: string, noteId: string): SavedConnection[] {
  return stored(db, userId, hasEnd(noteId));
}

/** Deletes the note's connections, in every state, as the server does once the note's deletion reaches it. */
export function deleteNoteConnections(db: Database, userId: string, noteId: string): void {
  for (const each of noteConnections(db, userId, noteId)) deleteDocument(db, userId, each.id);
}

/** Brings back the note's deleted connections, each as it was, but for those whose other note is deleted. */
export function undeleteNoteConnections(db: Database, userId: string, noteId: string): void {
  for (const each of read(db, userId, true, hasEnd(noteId))) {
    if (getDocument(db, userId, each.fromNoteId) && getDocument(db, userId, each.toNoteId)) {
      updateDocument(db, userId, each.id, { _deleted: false });
    }
  }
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

export type ReadingConnection = ListedConnection & {
  /** The end that is one of the capture's notes. */
  captureNoteId: string;
};

const surest = (a: SavedConnection, b: SavedConnection) => (b.confidence ?? -1) - (a.confidence ?? -1);

/**
 * The applied connections from the capture's notes, `noteIds`, to live, unarchived notes from other sources, one for
 * each such note, by its surest connection. The surest come first, and then by title.
 */
export function readingConnections(db: Database, userId: string, noteIds: string[]): ReadingConnection[] {
  if (noteIds.length === 0) return [];
  const capture = new Set(noteIds);
  const end = (field: string) => inArray(sql`json_extract(${content.document}, ${`$.${field}`})`, noteIds);
  const applied = stored(db, userId, or(end('fromNoteId'), end('toNoteId'))!).filter(
    (each) => each.state === 'applied' && !(capture.has(each.fromNoteId) && capture.has(each.toNoteId)),
  );
  const ends = applied.flatMap((each) => [each.fromNoteId, each.toNoteId]);
  const notes = new Map(notesWithIds(db, userId, ends).map((note) => [note.id, note]));

  const byNote = new Map<string, ReadingConnection>();
  for (const each of applied.sort(surest)) {
    const captureNoteId = capture.has(each.fromNoteId) ? each.fromNoteId : each.toNoteId;
    const captured = notes.get(captureNoteId);
    const other = notes.get(captureNoteId === each.fromNoteId ? each.toNoteId : each.fromNoteId);
    if (!captured || !other || byNote.has(other.id) || sourceOf(captured) === sourceOf(other)) continue;
    byNote.set(other.id, { ...each, captureNoteId, noteId: other.id, title: titled(other) });
  }
  return [...byNote.values()].sort((a, b) => surest(a, b) || a.title.localeCompare(b.title) || a.noteId.localeCompare(b.noteId));
}
