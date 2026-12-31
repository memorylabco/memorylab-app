import { createNote, updateDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { and, eq } from 'drizzle-orm';

export type NoteText = { title: string; content: string };

export type NoteTextSaved = { kind: 'saved' } | { kind: 'deleted' } | { kind: 'conflict'; stored: NoteText };

const text = (value: unknown) => (typeof value === 'string' ? value : '');

export const sameText = (a: NoteText, b: NoteText) => a.title === b.title && a.content === b.content;

const POINTED = /\[\[([^\]|]+)\|([^\]|]+)\]\]/g;

type Pointed = Map<string, string>;

const point = (content: string, links: Pointed) =>
  [...links].reduce((written, [title, id]) => written.split(`[[${title}]]`).join(`[[${id}|${title}]]`), content);

/** The `[[title]]` links, by title, that `stored` points at a note where `base` doesn't, if nothing else differs. */
function pointedSince(base: NoteText, stored: NoteText): Pointed | undefined {
  if (base.title !== stored.title) return undefined;
  const links: Pointed = new Map();
  for (const [link, id, title] of stored.content.matchAll(POINTED)) {
    if (base.content.includes(link) || !base.content.includes(`[[${title}]]`)) continue;
    if (links.has(title!) && links.get(title!) !== id) return undefined;
    links.set(title!, id!);
  }
  return links.size > 0 && point(base.content, links) === stored.content ? links : undefined;
}

/**
 * Saves a note's title and markdown only over a text the editor knew it had, given in `bases`, so another tab's
 * edit is never written over. A note not in storage is created when `mayCreate`, in `deckId` if given, and a deleted
 * note stays deleted.
 * A base whose `[[title]]` links were since pointed at their notes still counts, and the same links are pointed in
 * what is saved.
 */
export function saveNoteText(
  db: Database,
  userId: string,
  id: string,
  next: NoteText,
  { bases, mayCreate, deckId }: { bases: NoteText[]; mayCreate: boolean; deckId?: string },
): NoteTextSaved {
  const row = db
    .select({ deleted: content.deleted, document: content.document })
    .from(content)
    .where(and(eq(content.userId, userId), eq(content.id, id)))
    .get();
  if (!row) {
    if (!mayCreate) return { kind: 'deleted' };
    createNote(db, userId, id, { ...next, tags: [], topicId: deckId ?? null });
    return { kind: 'saved' };
  }
  if (row.deleted) return { kind: 'deleted' };
  const stored = { title: text(row.document.title), content: text(row.document.content) };
  if (sameText(stored, next)) return { kind: 'saved' };
  if (!bases.some((base) => sameText(base, stored))) {
    const pointed = bases.map((base) => pointedSince(base, stored)).find((links) => links !== undefined);
    if (!pointed) return { kind: 'conflict', stored };
    next = { ...next, content: point(next.content, pointed) };
    if (sameText(stored, next)) return { kind: 'saved' };
  }
  updateDocument(db, userId, id, next);
  return { kind: 'saved' };
}
