import { fold, holdsWords, searchTerms, stripNoteLinks, type ContentDocument } from '@memorylab/core';

export const noteTitle = (note: ContentDocument) =>
  typeof note.title === 'string' && note.title.trim() ? note.title : 'Untitled note';

const newestFirst = (a: ContentDocument, b: ContentDocument) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0);

/**
 * The notes whose titles hold every word of the query: those starting with it first, then those holding it as typed,
 * then the newest. Every note, newest first, for none.
 */
export function titleMatches(notes: ContentDocument[], query: string, limit: number): ContentDocument[] {
  const terms = searchTerms(query, fold);
  return notes
    .map((note) => ({ note, title: fold(noteTitle(note)) }))
    .filter(({ title }) => holdsWords(title, terms))
    .map(({ note, title }) => ({ note, rank: title.startsWith(terms.phrase) ? 2 : Number(title.includes(terms.phrase)) }))
    .sort((a, b) => b.rank - a.rank || newestFirst(a.note, b.note))
    .slice(0, limit)
    .map(({ note }) => note);
}

export const MIN_WORDS = 3;

/** Whether a note says enough to be related to others, by the count of words the phone asks for. */
export const saysEnough = (note: { title: string; content: string }) =>
  `${note.title} ${stripNoteLinks(note.content)}`.split(/[^\p{L}\p{N}]+/u).filter(Boolean).length >= MIN_WORDS;
