import type { ContentDocument } from '@memorylab/core';
import { createDocument, getDocument, topics, type Database } from '@memorylab/storage';

import { topicPaths, type TopicLike } from '../frame/topicPaths';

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
