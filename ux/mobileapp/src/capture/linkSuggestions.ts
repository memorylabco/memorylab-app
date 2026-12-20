import type { NoteRef } from '@memorylab/core';
import { findRelatedNotes, getDocument, type Database, type Request } from '@memorylab/storage';

import { titleOf } from '@/notes/notes';

export type LinkedNote = NoteRef;

const NOTE_LINK = /\[\[([^\]|]+)\|([^\]]+)\]\]/g;

/** The resolved links in a note's markdown, in order and without repeats. */
export function linkedNotes(markdown: string): LinkedNote[] {
  const seen = new Map<string, LinkedNote>();
  for (const [, id, title] of markdown.matchAll(NOTE_LINK)) if (!seen.has(id)) seen.set(id, { id, title });
  return [...seen.values()];
}

/** The words of a note that decide its suggestions; links are left out, so adding one doesn't count as a change. */
export function noteWords(title: string, markdown: string): string[] {
  return `${title} ${markdown.replace(/\[\[[^\]]*\]\]/g, ' ')}`
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

export const MIN_WORDS = 3;

/** A change is substantial when at least a fifth of the words, and at least three, were added or removed. */
export function changedSubstantially(before: string[], after: string[]): boolean {
  const counts = new Map<string, number>();
  for (const word of before) counts.set(word, (counts.get(word) ?? 0) + 1);
  for (const word of after) counts.set(word, (counts.get(word) ?? 0) - 1);
  let changed = 0;
  for (const count of counts.values()) changed += Math.abs(count);
  return changed >= Math.max(MIN_WORDS, Math.ceil(Math.max(before.length, after.length) / 5));
}

const MAX_SUGGESTIONS = 3;

/** The user's notes nearest in meaning to the note, nearest first, leaving out those it links to and those not on the phone. */
export async function suggestLinks(
  db: Database,
  userId: string,
  note: { title: string; content: string },
  send: Request,
  signal?: AbortSignal,
): Promise<LinkedNote[]> {
  const exclude = linkedNotes(note.content).map(({ id }) => id);
  const found = await findRelatedNotes(send, { title: note.title, content: note.content, exclude }, signal);
  const suggested: LinkedNote[] = [];
  for (const { id } of found) {
    const doc = getDocument(db, userId, id);
    if (doc?.contentType === 'note' && doc.isArchived !== true) suggested.push({ id, title: titleOf(doc) });
    if (suggested.length === MAX_SUGGESTIONS) break;
  }
  return suggested;
}
