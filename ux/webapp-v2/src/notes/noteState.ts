import { noteMergedInto, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { and, eq } from 'drizzle-orm';

export type NoteState = 'here' | 'merged' | 'deleted' | 'missing';

/** Whether storage holds a note, and if not, what became of it. */
export function noteState(db: Database, userId: string, noteId: string): NoteState {
  const row = db
    .select({ deleted: content.deleted, contentType: content.contentType })
    .from(content)
    .where(and(eq(content.userId, userId), eq(content.id, noteId)))
    .get();
  if (!row) return 'missing';
  if (!row.deleted) return 'here';
  if (row.contentType !== 'note') return 'missing';
  return noteMergedInto(db, userId, noteId) ? 'merged' : 'deleted';
}
