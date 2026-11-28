import { getDocument, updateDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { and, eq, sql } from 'drizzle-orm';

export type UngroupedNote = { id: string; title: string; content: string };

const text = (path: string) => sql<unknown>`json_extract(${content.document}, ${path})`;
const asText = (value: unknown) => (typeof value === 'string' ? value : '');

function deckIds(db: Database, userId: string): Set<string> {
  const rows = db
    .select({ id: content.id })
    .from(content)
    .where(and(eq(content.userId, userId), eq(content.deleted, false), eq(content.contentType, 'deck')))
    .all();
  return new Set(rows.map((row) => row.id));
}

/** The notes All notes lists under Ungrouped, whose deck id names no deck, archived or not, with their whole text. */
export function ungroupedNotes(db: Database, userId: string): UngroupedNote[] {
  const decks = deckIds(db, userId);
  return db
    .select({ id: content.id, deckId: content.topicId, title: text('$.title'), content: text('$.content') })
    .from(content)
    .where(
      and(eq(content.userId, userId), eq(content.deleted, false), eq(content.contentType, 'note'), eq(content.archived, false)),
    )
    .all()
    .filter((note) => note.deckId === null || !decks.has(note.deckId))
    .map((note) => ({ id: note.id, title: asText(note.title), content: asText(note.content) }));
}

/** Moves the note to the deck only if it is still ungrouped and the deck is neither archived nor deleted. */
export function acceptDeckSuggestion(db: Database, userId: string, noteId: string, deckId: string): boolean {
  const note = getDocument(db, userId, noteId);
  const deck = getDocument(db, userId, deckId);
  const ungrouped = !note?.topicId || !deckIds(db, userId).has(note.topicId);
  if (!note || note.isArchived || !ungrouped) return false;
  if (deck?.contentType !== 'deck' || deck.isArchived) return false;
  updateDocument(db, userId, noteId, { topicId: deckId });
  return true;
}
