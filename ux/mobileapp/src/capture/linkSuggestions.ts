import {
  buildRecallPrompt,
  buildRerankPrompt,
  MAX_POOL,
  parseModelJson,
  RECALL_MAX,
  resolveIndices,
  stripNoteLinks,
  validateAndFilter,
  type NoteRef,
  type NoteWithContent,
} from '@memorylab/core';

import { titleOf } from '@/notes/notes';
import { allNotes } from '@/storage/content';
import type { Database } from '@/storage/database';

export type LinkedNote = NoteRef;

/** Sends one user message to a content API completion preset and returns the model's text. */
export type Complete = (preset: 'relate-recall' | 'relate-rerank', prompt: string) => Promise<string>;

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

/** Runs the web's two-stage related-notes pipeline over the signed-in user's notes on the phone. */
export async function suggestLinks(
  db: Database,
  userId: string,
  note: { title: string; content: string },
  complete: Complete,
): Promise<LinkedNote[]> {
  const anchors: NoteWithContent[] = [{ id: '', title: note.title, content: stripNoteLinks(note.content) }];
  const pool = allNotes(db, userId)
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
    .slice(0, MAX_POOL)
    .map((doc) => ({
      id: doc.id,
      title: titleOf(doc),
      content: stripNoteLinks(typeof doc.content === 'string' ? doc.content : ''),
    }));
  if (!pool.length) return [];

  const recall = await complete('relate-recall', buildRecallPrompt(anchors, pool.map(({ id, title }) => ({ id, title }))));
  const survivors = resolveIndices((parseModelJson(recall) as { indices?: unknown } | null)?.indices, pool, RECALL_MAX);
  if (!survivors.length) return [];

  const rerank = await complete('relate-rerank', buildRerankPrompt(anchors, survivors));
  return validateAndFilter(parseModelJson(rerank), survivors, undefined).matches.map(({ id, title }) => ({ id, title }));
}
