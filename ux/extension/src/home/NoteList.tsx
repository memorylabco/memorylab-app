import { clozeOf, flashcardOf } from '@memorylab/core';
import type { Draft } from '../saving/draft';

export type ListedNote = { id: string; title: string; kind?: 'Flashcard' | 'Cloze' };

/** What a list shows of a note. */
export function listed(note: Draft): ListedNote {
  const kind = flashcardOf(note) ? 'Flashcard' : clozeOf(note) ? 'Cloze' : undefined;
  return { id: note.id, title: note.title, ...(kind ? { kind } : {}) };
}

/** Saved notes, each opening in the web app. */
export const NoteList = ({ notes }: { notes: ListedNote[] }) => (
  <ul className="note-list">
    {notes.map(({ id, title, kind }) => (
      <li key={id}>
        <a href={`${import.meta.env.VITE_WEB_APP_URL}/notes/${id}`} target="_blank" rel="noreferrer">
          <span className="note-list-title">{title}</span>
          {kind && <span className="note-list-kind">{kind}</span>}
        </a>
      </li>
    ))}
  </ul>
);
