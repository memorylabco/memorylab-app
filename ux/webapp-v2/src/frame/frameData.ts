import { useSyncExternalStore } from 'react';

import { useAuth } from '../auth/AuthProvider';
import { useToday } from '../revision/useToday';
import { useQuery, type Query } from '../storage/StorageProvider';
import type { FrameContent } from './frameContent';
import { topicPaths } from './topicPaths';

export type SyncState = 'synced' | 'syncing' | 'failing' | 'offline';

// `color` is the hex the deck document stores, one of core's deck swatches.
export type SidebarDeck = { id: string; title: string; color?: string; due: number };

// A topic's path names its parent topics first; decks with no topic have a null topicId.
// `notInDeck` is on that group alone, when some note is in no deck.
export type DeckGroup = { topicId: string | null; path: string[]; decks: SidebarDeck[]; notInDeck?: { due: number } };

export type PageNode = { id: string; title: string; children: PageNode[] };

export type FrameData = {
  due: number;
  notes: number;
  deckGroups: DeckGroup[];
  pages: PageNode[];
  sync: SyncState;
};

// The pages from the top of the tree down to the one with this id, or none if it isn't there.
export function pageTrail(pages: PageNode[], id: string): PageNode[] {
  for (const page of pages) {
    if (page.id === id) return [page];
    const below = pageTrail(page.children, id);
    if (below.length > 0) return [page, ...below];
  }
  return [];
}

function subscribe(onChange: () => void) {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
}

const online = () => navigator.onLine;

export const useOnline = () => useSyncExternalStore(subscribe, online);

const titled = (title: unknown, fallback: string) => (typeof title === 'string' && title.trim() ? title : fallback);

const byTitle = (a: { title: string; id: string }, b: { title: string; id: string }) =>
  a.title.localeCompare(b.title) || a.id.localeCompare(b.id);

const sum = (counts: { count: number }[]) => counts.reduce((total, row) => total + row.count, 0);

function deckGroups(content: FrameContent): DeckGroup[] {
  const paths = topicPaths(content.topics);
  const dueBy = new Map(content.due.map((row) => [row.deckId, row.count]));
  const groups = new Map<string | null, DeckGroup>();
  for (const deck of content.decks) {
    const topicId = typeof deck.topicId === 'string' && paths.has(deck.topicId) ? deck.topicId : null;
    const group = groups.get(topicId) ?? { topicId, path: topicId === null ? [] : paths.get(topicId)!, decks: [] };
    group.decks.push({
      id: deck.id,
      title: titled(deck.title, 'Untitled deck'),
      ...(typeof deck.color === 'string' ? { color: deck.color } : {}),
      due: dueBy.get(deck.id) ?? 0,
    });
    groups.set(topicId, group);
  }

  const active = new Set(content.decks.map((deck) => deck.id));
  const known = new Set([...active, ...content.archivedDeckIds]);
  const inNoDeck = (row: { deckId: string | null }) => row.deckId === null || !known.has(row.deckId);
  if (content.notes.some(inNoDeck)) {
    const group = groups.get(null) ?? { topicId: null, path: [], decks: [] };
    group.notInDeck = { due: sum(content.due.filter((row) => row.deckId === null || !active.has(row.deckId))) };
    groups.set(null, group);
  }

  for (const group of groups.values()) group.decks.sort(byTitle);
  const topics = [...groups.values()].filter((group) => group.topicId !== null);
  topics.sort((a, b) => a.path.join(' › ').localeCompare(b.path.join(' › ')));
  return [...topics, ...(groups.has(null) ? [groups.get(null)!] : [])];
}

type Outline = FrameContent['pages'][number];

// A page whose parent isn't listed, archived or deleted or never synced, goes at the top.
export function pageTree(pages: Outline[]): PageNode[] {
  const ids = new Set(pages.map((page) => page.id));
  const below = new Map<string | null, Outline[]>();
  for (const page of pages) {
    const parent = typeof page.parentId === 'string' && ids.has(page.parentId) ? page.parentId : null;
    below.set(parent, [...(below.get(parent) ?? []), page]);
  }
  const placed = new Set<string>();
  const nodes = (level: Outline[]): PageNode[] =>
    level
      .filter((page) => !placed.has(page.id))
      .map((page) => {
        placed.add(page.id);
        return { id: page.id, title: titled(page.title, 'Untitled page'), children: [] as PageNode[] };
      })
      .sort(byTitle)
      .map((node) => ({ ...node, children: nodes(below.get(node.id) ?? []) }));
  const roots = nodes(below.get(null) ?? []);
  // Pages whose parents form a loop have no way down from the top.
  const looped = nodes(pages.filter((page) => !placed.has(page.id)));
  return [...roots, ...looped].sort(byTitle);
}

// After a failed read, the last one no longer shows that every edit was sent.
function syncState(content: Query<FrameContent>, isOnline: boolean): SyncState {
  if (!isOnline) return 'offline';
  const status = content.error ? undefined : content.data?.sync;
  if (status?.failing) return 'failing';
  return status?.finished && status.unsent === 0 ? 'synced' : 'syncing';
}

/** `read` is false until the decks and pages have been read, or couldn't be. */
type ReadFrameData = FrameData & { read: boolean };

function frameDataOf(query: Query<FrameContent>, isOnline: boolean): ReadFrameData {
  const sync = syncState(query, isOnline);
  const content = query.data;
  if (!content) return { read: query.error !== undefined, due: 0, notes: 0, deckGroups: [], pages: [], sync };
  return { read: true, due: sum(content.due), notes: sum(content.notes), deckGroups: deckGroups(content), pages: pageTree(content.pages), sync };
}

// The frame's one source of data.
export function useFrameData(): ReadFrameData {
  const { user } = useAuth();
  const { today } = useToday();
  const content = useQuery('frameContent', user?.id ?? '', today);
  return frameDataOf(content, useOnline());
}
