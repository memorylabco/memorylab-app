import { connection, connectionType, type ConnectionFields, type SavedConnection } from '@memorylab/core';
import { and, eq, or, sql, type SQL } from 'drizzle-orm';

import { getDocument, putDocument, updateDocument } from './content';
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

export type ListedConnection = SavedConnection & { noteId: string; title: string };

export function listedConnections(db: Database, userId: string, noteId: string): ListedConnection[] {
  return [];
}

export type ConnectionCandidate = { id: string; title: string };

export function connectionCandidates(db: Database, userId: string, noteId: string, ids: string[]): ConnectionCandidate[] {
  return [];
}
