import { createNote, updateDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { and, eq } from 'drizzle-orm';

export type NoteText = { title: string; content: string };

export type NoteTextSaved = { kind: 'saved' } | { kind: 'deleted' } | { kind: 'conflict'; stored: NoteText };

const text = (value: unknown) => (typeof value === 'string' ? value : '');

export const sameText = (a: NoteText, b: NoteText) => a.title === b.title && a.content === b.content;

/**
 * Saves a note's title and markdown only over a text the editor knew it had, given in `bases`, so another tab's
 * edit is never written over. A note not in storage is created when `mayCreate`, and a deleted note stays deleted.
 */
export function saveNoteText(
  db: Database,
  userId: string,
  id: string,
  next: NoteText,
  { bases, mayCreate }: { bases: NoteText[]; mayCreate: boolean },
): NoteTextSaved {
  const row = db
    .select({ deleted: content.deleted, document: content.document })
    .from(content)
    .where(and(eq(content.userId, userId), eq(content.id, id)))
    .get();
  if (!row) {
    if (!mayCreate) return { kind: 'deleted' };
    createNote(db, userId, id, { ...next, tags: [], topicId: null });
    return { kind: 'saved' };
  }
  if (row.deleted) return { kind: 'deleted' };
  const stored = { title: text(row.document.title), content: text(row.document.content) };
  if (sameText(stored, next)) return { kind: 'saved' };
  if (!bases.some((base) => sameText(base, stored))) return { kind: 'conflict', stored };
  updateDocument(db, userId, id, next);
  return { kind: 'saved' };
}
