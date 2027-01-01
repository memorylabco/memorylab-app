import { topicPaths as titlePaths, withDeckColor, type ContentDocument } from '@memorylab/core';
import {
  archivedDecks,
  createDocument,
  decks,
  getDocument,
  noteCountsByDeck,
  notesByDeck,
  notesDueToday,
  notesDueTodayByDeck,
  pageOutlines,
  removeDeck,
  topics,
  updateDocument,
  type Database,
  type DeckCount,
  type DeckNotes,
} from '@memorylab/storage';
import { randomUUID } from 'expo-crypto';
import { cardKinds } from '@/notes/notes';
import type { Change } from '@/storage/useContent';

export const ungrouped = 'Ungrouped';

export const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

const byTitle = (a: ContentDocument, b: ContentDocument) =>
  String(a.title ?? '').localeCompare(String(b.title ?? ''));

export function topicPaths(all: ContentDocument[]) {
  return new Map([...titlePaths(all)].map(([id, titles]) => [id, titles.join(' › ')]));
}

export type DeckSummary = { deck: ContentDocument; notes: number; due: number };
// A section with no topicId holds the decks with no topic.
export type DeckSection = { topicId: string | null; title: string; decks: DeckSummary[] };
export type Library = { sections: DeckSection[]; archived: DeckSection[]; notes: number; ungroupedNotes: number; pages: number };

function sectionsOf(deckDocs: ContentDocument[], paths: Map<string, string>, notes: Map<unknown, number>, due: Map<unknown, number>) {
  const sections = new Map<string, DeckSection>();
  const loose: DeckSection = { topicId: null, title: ungrouped, decks: [] };
  for (const deck of [...deckDocs].sort(byTitle)) {
    const summary = { deck, notes: notes.get(deck.id) ?? 0, due: due.get(deck.id) ?? 0 };
    const title = paths.get(deck.topicId);
    if (title === undefined) {
      loose.decks.push(summary);
      continue;
    }
    const section: DeckSection = sections.get(deck.topicId) ?? { topicId: deck.topicId, title, decks: [] };
    section.decks.push(summary);
    sections.set(deck.topicId, section);
  }
  return [
    ...[...sections.values()].sort((a, b) => a.title.localeCompare(b.title)),
    ...(loose.decks.length ? [loose] : []),
  ];
}

export type DeckChoice = { id: string; title: string; color?: string };

/** The decks a note can be moved to, by title. */
export const deckChoices = (db: Database, userId: string): DeckChoice[] =>
  decks(db, userId)
    .map((deck) => ({
      id: deck.id,
      title: (typeof deck.title === 'string' && deck.title) || 'Untitled deck',
      color: typeof deck.customization?.color === 'string' ? deck.customization.color : undefined,
    }))
    .sort((a, b) => a.title.localeCompare(b.title));

const sum = (rows: DeckCount[]) => rows.reduce((total, row) => total + row.count, 0);

/** How many of the notes counted are in none of the decks, archived ones included. */
export function countUngrouped(counts: DeckCount[], decks: ContentDocument[]): number {
  const deckIds = new Set<string | null>(decks.map((deck) => deck.id));
  return sum(counts.filter((row) => !deckIds.has(row.deckId)));
}

export function readLibrary(db: Database, userId: string): Library {
  const active = decks(db, userId);
  const archived = archivedDecks(db, userId);
  const paths = topicPaths(topics(db, userId));
  const counts = noteCountsByDeck(db, userId);
  const noteCounts = new Map(counts.map((row) => [row.deckId, row.count]));
  const dueCounts = new Map(notesDueTodayByDeck(db, userId).map((row) => [row.deckId, row.count]));

  return {
    sections: sectionsOf(active, paths, noteCounts, dueCounts),
    archived: sectionsOf(archived, paths, noteCounts, dueCounts),
    notes: sum(counts),
    ungroupedNotes: countUngrouped(counts, [...active, ...archived]),
    pages: pageOutlines(db, userId).length,
  };
}

function byNextReview(a: ContentDocument, b: ContentDocument) {
  const [first, second] = [a, b].map((note) => note.reviewData?.nextReviewDate);
  if (first === second) return 0;
  if (typeof first !== 'string') return typeof second === 'string' ? 1 : 0;
  if (typeof second !== 'string') return -1;
  return first < second ? -1 : 1;
}

export type DeckDetail = {
  deck: ContentDocument;
  topic?: string;
  archived: boolean;
  /** Soonest review first, and those with none last. */
  notes: ContentDocument[];
  /** The ids of the notes due today. */
  due: Set<string>;
  cards: number;
};

export function readDeck(db: Database, userId: string, deckId: string, now: Date): DeckDetail | undefined {
  const deck = getDocument(db, userId, deckId);
  if (deck?.contentType !== 'deck') return undefined;
  const notes = notesByDeck(db, userId, deckId).sort((a, b) => byNextReview(a, b) || byTitle(a, b));
  return {
    deck,
    topic: topicPaths(topics(db, userId)).get(deck.topicId),
    archived: deck.isArchived === true,
    notes,
    due: new Set(notesDueToday(db, userId, now).filter((note) => note.topicId === deckId).map((note) => note.id)),
    cards: notes.reduce((sum, note) => sum + cardKinds(note).length, 0),
  };
}

export type TopicChoice = { id: string; title: string; path: string; depth: number; decks: number };

export function readTopicChoices(db: Database, userId: string): TopicChoice[] {
  const all = topics(db, userId).sort(byTitle);
  const paths = topicPaths(all);
  const ids = new Set(all.map((topic) => topic.id));
  const deckCounts = new Map<string, number>();
  for (const deck of decks(db, userId)) deckCounts.set(deck.topicId, (deckCounts.get(deck.topicId) ?? 0) + 1);

  const choice = (topic: ContentDocument, depth: number): TopicChoice => ({
    id: topic.id,
    title: String(topic.title ?? ''),
    path: paths.get(topic.id) ?? '',
    depth,
    decks: deckCounts.get(topic.id) ?? 0,
  });
  const choices: TopicChoice[] = [];
  const add = (topic: ContentDocument, depth: number, seen: Set<string>) => {
    choices.push(choice(topic, depth));
    seen.add(topic.id);
    for (const child of all) {
      if (child.parentId === topic.id && !seen.has(child.id)) add(child, depth + 1, seen);
    }
  };
  const seen = new Set<string>();
  for (const topic of all) {
    if (!ids.has(topic.parentId)) add(topic, 0, seen);
  }
  // Topics whose parents form a loop have no root.
  for (const topic of all) {
    if (!seen.has(topic.id)) add(topic, 0, seen);
  }
  return choices;
}

export const createDeck =
  (fields: { title: string; description?: string; topicId: string | null; color: string }): Change<ContentDocument> =>
  (db, userId) => {
    const { color, description, ...rest } = fields;
    return createDocument(db, {
      id: randomUUID(),
      userId,
      contentType: 'deck',
      ...rest,
      ...(description ? { description } : {}),
      customization: { color },
    });
  };

export const createTopic =
  (title: string): Change<ContentDocument> =>
  (db, userId) =>
    createDocument(db, { id: randomUUID(), userId, contentType: 'topic', title });

export const renameDeck =
  (deckId: string, title: string): Change<ContentDocument> =>
  (db, userId) =>
    updateDocument(db, userId, deckId, { title });

export const colorDeck =
  (deckId: string, color: string): Change<ContentDocument> =>
  (db, userId) =>
    updateDocument(db, userId, deckId, { customization: withDeckColor(getDocument(db, userId, deckId), color) });

export const moveDeck =
  (deckId: string, topicId: string | null): Change<ContentDocument> =>
  (db, userId) =>
    updateDocument(db, userId, deckId, { topicId });

export const archiveDeck =
  (deckId: string, isArchived: boolean): Change<ContentDocument> =>
  (db, userId) =>
    updateDocument(db, userId, deckId, { isArchived });

export const deleteDeck =
  (deckId: string, notes: DeckNotes): Change<number> =>
  (db, userId) =>
    removeDeck(db, userId, deckId, notes);
