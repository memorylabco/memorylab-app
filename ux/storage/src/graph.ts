import { pointLinks, type GraphContent } from '@memorylab/core';

import { connections } from './connections';
import { allNotes, archivedDecks, archivedNotes, createNote, decks, topics, updateDocument } from './content';
import type { Database } from './database';

const PENDING = /\[\[([^\]|]+)\]\]/g;

const titled = (title: unknown, untitled: string) => (typeof title === 'string' && title.trim() ? title : untitled);

/** Every note not archived, with the titles of the notes not written yet it links to, every connection, and every deck and topic. */
export function graphContent(db: Database, userId: string): GraphContent {
  // A note stays in its deck when the deck is archived.
  const everyDeck = [...decks(db, userId), ...archivedDecks(db, userId)];
  const colours = new Map(everyDeck.map((deck) => [deck.id, deck.customization?.color]));
  const notes = allNotes(db, userId).map((note) => {
    const text = typeof note.content === 'string' ? note.content : '';
    const deckId = typeof note.topicId === 'string' ? note.topicId : null;
    const color = deckId === null ? undefined : colours.get(deckId);
    return {
      id: note.id,
      title: titled(note.title, 'Untitled note'),
      deckId,
      ...(typeof color === 'string' ? { color } : {}),
      unwritten: [...text.matchAll(PENDING)].map((match) => match[1]!),
    };
  });
  return {
    notes,
    connections: connections(db, userId),
    decks: [
      ...everyDeck.map((deck) => {
        const color = colours.get(deck.id);
        return { id: deck.id, title: titled(deck.title, 'Untitled deck'), ...(typeof color === 'string' ? { color } : {}), topic: false };
      }),
      ...topics(db, userId).map((topic) => ({ id: topic.id, title: titled(topic.title, 'Untitled topic'), topic: true })),
    ],
  };
}

/** Writes the note a `[[title]]` link names, and points every note's `[[title]]` at it, archived notes too. */
export function writeLinkedNote(db: Database, userId: string, id: string, title: string): void {
  createNote(db, userId, id, { title, content: '', tags: [], topicId: null });
  for (const note of [...allNotes(db, userId), ...archivedNotes(db, userId)]) {
    if (typeof note.content !== 'string') continue;
    const pointed = pointLinks(note.content, title, id);
    if (pointed !== note.content) updateDocument(db, userId, note.id, { content: pointed });
  }
}
