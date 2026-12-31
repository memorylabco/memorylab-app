import { topicPaths, withDeckColor, type ContentDocument, type TopicLike } from '@memorylab/core';
import { createDocument, getDocument, topics, updateDocument, type Database } from '@memorylab/storage';

/** A topic you have by its id, a new one to make, or none. */
export type TopicPick = string | null | { newId: string; title: string };

export type TopicChoice = { id: string; path: string };

/** Each topic as its path, which names a topic another app nested under its parent first, sorted by path. */
export function topicChoices(all: TopicLike[]): TopicChoice[] {
  const paths = topicPaths(all);
  return all
    .map((topic) => ({ id: topic.id, path: paths.get(topic.id)!.join(' › ') }))
    .sort((a, b) => a.path.localeCompare(b.path) || a.id.localeCompare(b.id));
}

const folded = (title: string) => title.trim().toLocaleLowerCase();

// Topics are one level deep, so a new one has no parent, and one named as a top-level topic you have is that topic.
function topicFor(db: Database, userId: string, pick: TopicPick): string | null {
  if (pick === null || typeof pick === 'string') return pick;
  const all = topics(db, userId);
  if (all.some((topic) => topic.id === pick.newId)) return pick.newId;
  const paths = topicPaths(all);
  const same = all.find((topic) => {
    const path = paths.get(topic.id)!;
    return path.length === 1 && folded(path[0]!) === folded(pick.title);
  });
  if (same) return same.id;
  return createDocument(db, { id: pick.newId, userId, contentType: 'topic', title: pick.title.trim() }).id;
}

export type NewDeck = { id: string; title: string; color: string; topic: TopicPick };

/** Creates the deck, and its new topic, under ids the page chose, so sending it again creates nothing more. */
export function createDeck(db: Database, userId: string, deck: NewDeck): ContentDocument {
  const existing = getDocument(db, userId, deck.id);
  if (existing) return existing;
  return createDocument(db, {
    id: deck.id,
    userId,
    contentType: 'deck',
    title: deck.title.trim(),
    topicId: topicFor(db, userId, deck.topic),
    customization: { color: deck.color },
  });
}

function storedDeck(db: Database, userId: string, deckId: string): ContentDocument {
  const deck = getDocument(db, userId, deckId);
  if (deck?.contentType !== 'deck') throw new Error('This deck isn’t here any more.');
  return deck;
}

export function renameDeck(db: Database, userId: string, deckId: string, title: string): ContentDocument {
  storedDeck(db, userId, deckId);
  return updateDocument(db, userId, deckId, { title: title.trim() });
}

export function colourDeck(db: Database, userId: string, deckId: string, color: string): ContentDocument {
  return updateDocument(db, userId, deckId, { customization: withDeckColor(storedDeck(db, userId, deckId), color) });
}

export function moveDeck(db: Database, userId: string, deckId: string, topic: TopicPick): ContentDocument {
  storedDeck(db, userId, deckId);
  return updateDocument(db, userId, deckId, { topicId: topicFor(db, userId, topic) });
}

/** Archives or restores the deck; its notes' due counts follow, as they leave out an archived deck's notes. */
export function archiveDeck(db: Database, userId: string, deckId: string, archived: boolean): ContentDocument {
  storedDeck(db, userId, deckId);
  return updateDocument(db, userId, deckId, { isArchived: archived });
}
