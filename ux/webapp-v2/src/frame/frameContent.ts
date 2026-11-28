import {
  archivedDecks,
  decks,
  noteCountsByDeck,
  notesDueTodayByDeck,
  pageOutlines,
  topics,
  type Database,
  type DeckCount,
  type PageOutline,
} from '@memorylab/storage';

import { syncStatus, type SyncStatus } from '../sync/syncStatus';

export type TopicOutline = { id: string; title: unknown; parentId: unknown };
export type DeckOutline = { id: string; title: unknown; topicId: unknown; color: unknown };

export type FrameContent = {
  decks: DeckOutline[];
  archivedDeckIds: string[];
  topics: TopicOutline[];
  notes: DeckCount[];
  due: DeckCount[];
  pages: PageOutline[];
  sync: SyncStatus;
};

// One read, as every write in any tab reads the frame again, and the editor writes as you type.
export function frameContent(db: Database, userId: string, now: Date = new Date()): FrameContent {
  return {
    decks: decks(db, userId).map((deck) => ({
      id: deck.id,
      title: deck.title,
      topicId: deck.topicId,
      color: deck.customization?.color,
    })),
    archivedDeckIds: archivedDecks(db, userId).map((deck) => deck.id),
    topics: topics(db, userId).map((topic) => ({ id: topic.id, title: topic.title, parentId: topic.parentId })),
    notes: noteCountsByDeck(db, userId),
    due: notesDueTodayByDeck(db, userId, now),
    pages: pageOutlines(db, userId),
    sync: syncStatus(db, userId),
  };
}
