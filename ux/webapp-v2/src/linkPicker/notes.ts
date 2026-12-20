import {
  buildRecallPrompt,
  buildRerankPrompt,
  MAX_POOL,
  parseModelJson,
  RECALL_MAX,
  resolveIndices,
  stripNoteLinks,
  validateAndFilter,
  type ContentDocument,
  type RelatedNoteMatch,
} from '@memorylab/core';

import type { Ai } from '@memorylab/agent/ai';

export const noteTitle = (note: ContentDocument) =>
  typeof note.title === 'string' && note.title.trim() ? note.title : 'Untitled note';

/** Folded for matching: any case, with or without accents. */
export const fold = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase();

const newestFirst = (a: ContentDocument, b: ContentDocument) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0);

/** The notes whose titles hold the query, those starting with it first, then the newest; every note, newest first, for none. */
export function titleMatches(notes: ContentDocument[], query: string, limit: number): ContentDocument[] {
  const wanted = fold(query.trim());
  return notes
    .map((note) => ({ note, at: fold(noteTitle(note)).indexOf(wanted) }))
    .filter(({ at }) => at >= 0)
    .sort((a, b) => Number(b.at === 0) - Number(a.at === 0) || newestFirst(a.note, b.note))
    .slice(0, limit)
    .map(({ note }) => note);
}

export const MIN_WORDS = 3;

/** Whether a note says enough to be related to others, by the count of words the phone asks for. */
export const saysEnough = (note: { title: string; content: string }) =>
  `${note.title} ${stripNoteLinks(note.content)}`.split(/[^\p{L}\p{N}]+/u).filter(Boolean).length >= MIN_WORDS;

/**
 * Asks the relate presets, as the phone's capture does, which of `notes` relate to the note being written: a recall
 * over their titles, newest first, then a rerank over the text of those it kept.
 */
export async function relatedByMeaning(
  ai: Ai,
  note: { title: string; content: string },
  notes: ContentDocument[],
): Promise<RelatedNoteMatch[]> {
  const anchors = [{ id: '', title: note.title, content: stripNoteLinks(note.content) }];
  const pool = [...notes]
    .sort(newestFirst)
    .slice(0, MAX_POOL)
    .map((doc) => ({ id: doc.id, title: noteTitle(doc), content: stripNoteLinks(typeof doc.content === 'string' ? doc.content : '') }));
  if (!pool.length) return [];

  const ask = (preset: string, content: string) => ai.complete({ messages: [{ role: 'user', content }], preset });
  const recall = await ask('relate-recall', buildRecallPrompt(anchors, pool.map(({ id, title }) => ({ id, title }))));
  const survivors = resolveIndices((parseModelJson(recall) as { indices?: unknown } | null)?.indices, pool, RECALL_MAX);
  if (!survivors.length) return [];

  const rerank = await ask('relate-rerank', buildRerankPrompt(anchors, survivors));
  return validateAndFilter(parseModelJson(rerank), survivors, undefined).matches;
}
