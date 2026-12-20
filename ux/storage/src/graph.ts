import type { GraphContent } from '@memorylab/core';

import { connections } from './connections';
import { allNotes, archivedDecks, archivedNotes, createNote, decks, updateDocument } from './content';
import type { Database } from './database';

const PENDING = /\[\[([^\]|]+)\]\]/g;

const titled = (title: unknown) => (typeof title === 'string' && title.trim() ? title : 'Untitled note');

/** Every note not archived, with the titles of the notes not written yet it links to, and every connection. */
export function graphContent(db: Database, userId: string): GraphContent {
  // A note stays in its deck when the deck is archived.
  const colours = new Map([...decks(db, userId), ...archivedDecks(db, userId)].map((deck) => [deck.id, deck.customization?.color]));
  const notes = allNotes(db, userId).map((note) => {
    const text = typeof note.content === 'string' ? note.content : '';
    const deckId = typeof note.topicId === 'string' ? note.topicId : null;
    const color = deckId === null ? undefined : colours.get(deckId);
    return {
      id: note.id,
      title: titled(note.title),
      deckId,
      ...(typeof color === 'string' ? { color } : {}),
      unwritten: [...text.matchAll(PENDING)].map((match) => match[1]!),
    };
  });
  return { notes, connections: connections(db, userId) };
}

/** Writes the note a `[[title]]` link names, and points every note's `[[title]]` at it, archived notes too. */
export function writeLinkedNote(db: Database, userId: string, id: string, title: string): void {
  createNote(db, userId, id, { title, content: '', tags: [], topicId: null });
  const pending = `[[${title}]]`;
  for (const note of [...allNotes(db, userId), ...archivedNotes(db, userId)]) {
    if (typeof note.content === 'string' && note.content.includes(pending)) {
      updateDocument(db, userId, note.id, { content: note.content.split(pending).join(`[[${id}|${title}]]`) });
    }
  }
}
