import type { ContentDocument } from '@memorylab/core';
import { randomUUID } from 'expo-crypto';
import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';

import { useAuth } from '@/auth/AuthProvider';
import {
  allNotes,
  createDocument,
  decks,
  deleteDeck as deleteStoredDeck,
  getDocument,
  notesByDeck,
  topics,
  updateDocument,
} from '@/storage/content';
import { appDatabase, type Database } from '@/storage/database';

export const swatches = [
  { hex: '#FBA73B', name: 'Orange' },
  { hex: '#E9C46A', name: 'Yellow' },
  { hex: '#9CC3A3', name: 'Green' },
  { hex: '#7FA7D9', name: 'Blue' },
  { hex: '#B9A3D1', name: 'Purple' },
  { hex: '#E8A0A0', name: 'Pink' },
] as const;

export const ungrouped = 'Ungrouped';

export function deckColor(deck: ContentDocument): string | undefined {
  const color = deck.customization?.color;
  return typeof color === 'string' ? color : undefined;
}

export function colorName(hex: string | undefined) {
  return swatches.find((swatch) => swatch.hex.toLowerCase() === hex?.toLowerCase())?.name;
}

export const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

const byTitle = (a: ContentDocument, b: ContentDocument) =>
  String(a.title ?? '').localeCompare(String(b.title ?? ''));

const isDue = (doc: ContentDocument, now: string) => {
  const next = doc.reviewData?.nextReviewDate;
  return typeof next === 'string' && next <= now;
};

export function topicPaths(all: ContentDocument[]) {
  const byId = new Map(all.map((topic) => [topic.id, topic]));
  const path = (topic: ContentDocument) => {
    const titles = [String(topic.title ?? '')];
    const seen = new Set([topic.id]);
    let parent = byId.get(topic.parentId);
    while (parent && !seen.has(parent.id)) {
      titles.unshift(String(parent.title ?? ''));
      seen.add(parent.id);
      parent = byId.get(parent.parentId);
    }
    return titles.join(' › ');
  };
  return new Map(all.map((topic) => [topic.id, path(topic)]));
}

export type DeckSummary = { deck: ContentDocument; notes: number; due: number };
// A section with no topicId holds the decks with no topic.
export type DeckSection = { topicId: string | null; title: string; decks: DeckSummary[] };
export type Library = { sections: DeckSection[]; notes: number; ungroupedNotes: number };

export function readLibrary(db: Database, userId: string): Library {
  const now = new Date().toISOString();
  const allDecks = decks(db, userId).sort(byTitle);
  const paths = topicPaths(topics(db, userId));
  const notes = allNotes(db, userId);
  const counts = new Map<string, { notes: number; due: number }>();
  for (const note of notes) {
    const count = counts.get(note.topicId) ?? { notes: 0, due: 0 };
    count.notes += 1;
    if (isDue(note, now)) count.due += 1;
    counts.set(note.topicId, count);
  }

  const sections = new Map<string, DeckSection>();
  const loose: DeckSection = { topicId: null, title: ungrouped, decks: [] };
  for (const deck of allDecks) {
    const summary = { deck, notes: 0, due: 0, ...counts.get(deck.id) };
    const title = paths.get(deck.topicId);
    if (title === undefined) {
      loose.decks.push(summary);
      continue;
    }
    const section: DeckSection = sections.get(deck.topicId) ?? { topicId: deck.topicId, title, decks: [] };
    section.decks.push(summary);
    sections.set(deck.topicId, section);
  }

  const deckIds = new Set(allDecks.map((deck) => deck.id));
  return {
    sections: [
      ...[...sections.values()].sort((a, b) => a.title.localeCompare(b.title)),
      ...(loose.decks.length ? [loose] : []),
    ],
    notes: notes.length,
    ungroupedNotes: notes.filter((note) => !deckIds.has(note.topicId)).length,
  };
}

export type DeckDetail = {
  deck: ContentDocument;
  topic?: string;
  notes: ContentDocument[];
  due: number;
  cards: number;
};

export function readDeck(db: Database, userId: string, deckId: string): DeckDetail | undefined {
  const deck = getDocument(db, userId, deckId);
  if (deck?.contentType !== 'deck') return undefined;
  const now = new Date().toISOString();
  const notes = notesByDeck(db, userId, deckId).sort(byTitle);
  return {
    deck,
    topic: topicPaths(topics(db, userId)).get(deck.topicId),
    notes,
    due: notes.filter((note) => isDue(note, now)).length,
    cards: notes.reduce((sum, note) => sum + (note.flashcard ? 1 : 0) + (note.cloze ? 1 : 0), 0),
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

// Screens read storage synchronously, so a write only has to tell them to read again.
let version = 0;
const listeners = new Set<() => void>();

function changed() {
  version += 1;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useUserId() {
  return useAuth().user?.id ?? '';
}

export function useContent<T>(read: (db: Database, userId: string) => T): T {
  // The memo is keyed on writes and focus, which the compiler can't see.
  'use no memo';
  const userId = useUserId();
  const written = useSyncExternalStore(subscribe, () => version);
  const [focused, setFocused] = useState(0);
  useFocusEffect(useCallback(() => setFocused((count) => count + 1), []));
  return useMemo(() => read(appDatabase(), userId), [read, userId, written, focused]);
}

type Change<T> = (db: Database, userId: string) => T;

export function useWrite() {
  const userId = useUserId();
  return <T,>(change: Change<T>): T => {
    const result = change(appDatabase(), userId);
    changed();
    return result;
  };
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

// The web may keep other settings beside the colour.
export const colorDeck =
  (deckId: string, color: string): Change<ContentDocument> =>
  (db, userId) =>
    updateDocument(db, userId, deckId, {
      customization: { ...getDocument(db, userId, deckId)?.customization, color },
    });

export const moveDeck =
  (deckId: string, topicId: string | null): Change<ContentDocument> =>
  (db, userId) =>
    updateDocument(db, userId, deckId, { topicId });

export const deleteDeck =
  (deckId: string): Change<void> =>
  (db, userId) =>
    deleteStoredDeck(db, userId, deckId);
