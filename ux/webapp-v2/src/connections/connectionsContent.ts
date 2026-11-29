import { allNotes, archivedDecks, archivedNotes, createNote, decks, updateDocument, type Database } from '@memorylab/storage';

const RESOLVED = /\[\[([^\]|]+)\|[^\]]+\]\]/g;
const PENDING = /\[\[([^\]|]+)\]\]/g;

export type ConnectionNote = {
  id: string;
  title: string;
  deckId: string | null;
  color?: string;
  /** The ids its `[[id|text]]` links name. */
  links: string[];
  /** The titles its `[[title]]` links name, for notes not written yet. */
  unwritten: string[];
};

const titled = (title: unknown) => (typeof title === 'string' && title.trim() ? title : 'Untitled note');

/** Every note not archived, with the notes it links to, read where the text is so only the links cross to the screen. */
export function connectionsContent(db: Database, userId: string): ConnectionNote[] {
  // A note stays in its deck when the deck is archived.
  const colours = new Map([...decks(db, userId), ...archivedDecks(db, userId)].map((deck) => [deck.id, deck.customization?.color]));
  return allNotes(db, userId).map((note) => {
    const text = typeof note.content === 'string' ? note.content : '';
    const deckId = typeof note.topicId === 'string' ? note.topicId : null;
    const color = deckId === null ? undefined : colours.get(deckId);
    return {
      id: note.id,
      title: titled(note.title),
      deckId,
      ...(typeof color === 'string' ? { color } : {}),
      links: [...text.matchAll(RESOLVED)].map((match) => match[1]!),
      unwritten: [...text.matchAll(PENDING)].map((match) => match[1]!),
    };
  });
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
