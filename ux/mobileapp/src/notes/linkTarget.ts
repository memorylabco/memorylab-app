import { getDocument, noteMergedInto, type Database } from '@memorylab/storage';

/** The note a link leads to, or why it leads nowhere. A note merged into another leads to the one kept. */
export function linkTarget(db: Database, userId: string, noteId: string): { id: string } | 'archived' | 'missing' {
  const id = noteMergedInto(db, userId, noteId) ?? noteId;
  const note = getDocument(db, userId, id);
  if (note?.contentType !== 'note') return 'missing';
  return note.isArchived === true ? 'archived' : { id };
}
