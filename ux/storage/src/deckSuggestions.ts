import type { NoteText } from '@memorylab/core';
import { and, eq, sql } from 'drizzle-orm';

import { getDocument, updateDocument } from './content';
import type { Database } from './database';
import { content } from './schema';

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

/** cyrb53: a fast 53-bit hash, enough to tell an edited note from the one asked about. */
export function textHash({ title, content }: NoteText): string {
  const text = `${title}\u0000${content}`;
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const char = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ char, 2654435761);
    h2 = Math.imul(h2 ^ char, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

// Each note is its own request, as the endpoint takes one note.
const atOnce = 3;

type Job = (signal: AbortSignal) => Promise<void>;

/** Runs a few jobs at a time, each key once, until stopped. */
export function askQueue() {
  const controller = new AbortController();
  const asked = new Set<string>();
  const queue: { key: string; job: Job }[] = [];
  let running = 0;
  const pump = () => {
    while (running < atOnce && queue.length > 0 && !controller.signal.aborted) {
      const { job } = queue.shift()!;
      running += 1;
      void job(controller.signal).finally(() => {
        running -= 1;
        pump();
      });
    }
  };
  return {
    want(key: string, job: Job) {
      if (asked.has(key)) return;
      asked.add(key);
      queue.push({ key, job });
      pump();
    },
    forget(key: string) {
      asked.delete(key);
    },
    /** Drops the jobs not started yet, which `want` can then add again. */
    drop() {
      for (const { key } of queue.splice(0)) asked.delete(key);
    },
    stop() {
      controller.abort();
      queue.length = 0;
    },
  };
}
