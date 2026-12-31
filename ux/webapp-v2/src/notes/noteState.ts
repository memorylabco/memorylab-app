import { noteMergedInto, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { and, eq } from 'drizzle-orm';

export type NoteState = { state: 'here' } | { state: 'merged'; into: string } | { state: 'deleted' } | { state: 'missing' };

/** Whether storage holds a note, and if not, what became of it. */
export function noteState(db: Database, userId: string, noteId: string): NoteState {
  const row = db
    .select({ deleted: content.deleted })
    .from(content)
    .where(and(eq(content.userId, userId), eq(content.id, noteId)))
    .get();
  if (!row) return { state: 'missing' };
  if (!row.deleted) return { state: 'here' };
  const into = noteMergedInto(db, userId, noteId);
  return into ? { state: 'merged', into } : { state: 'deleted' };
}
