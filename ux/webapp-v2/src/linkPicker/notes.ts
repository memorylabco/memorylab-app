import { fold, stripNoteLinks, type ContentDocument } from '@memorylab/core';

export const noteTitle = (note: ContentDocument) =>
  typeof note.title === 'string' && note.title.trim() ? note.title : 'Untitled note';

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
