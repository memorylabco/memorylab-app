import { useSyncExternalStore } from 'react';

export type SyncState = 'synced' | 'offline';

// `color` is the hex the deck document stores, one of core's deck swatches.
export type SidebarDeck = { id: string; title: string; color?: string; due: number };

// A topic's path names its parent topics first; decks with no topic have a null topicId.
export type DeckGroup = { topicId: string | null; path: string[]; decks: SidebarDeck[] };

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

// The frame's one source of data. v2 has no storage yet, so it shows no decks, notes or pages.
export function useFrameData(): FrameData {
  const isOnline = useOnline();
  return { due: 0, notes: 0, deckGroups: [], pages: [], sync: isOnline ? 'synced' : 'offline' };
}
