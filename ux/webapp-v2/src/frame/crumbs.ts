import { pageTrail } from '@memorylab/core';

import type { FrameData } from './frameData';
import type { Place } from './place';
import type { Crumb } from './TopBar';

const plainTitles = {
  home: 'Home',
  revision: 'Revise',
  notes: 'All notes',
  connections: 'Connections',
  archive: 'Archive',
  settings: 'Settings',
  'not-found': 'Not found',
};

const kindTitles = { ...plainTitles, deck: 'Deck', page: 'Page', 'new-page': 'New page', note: 'Note', 'new-note': 'New note' };

/** What kind of screen a place shows, for the browser's title. */
export const kindOf = (place: Place) => kindTitles[place.screen];

const allNotes: Crumb = { label: 'All notes', to: '/notes' };

// v2 has no Decks page and topics have no page of their own, so neither links anywhere.
export function crumbsFor(place: Place, data: FrameData): Crumb[] {
  switch (place.screen) {
    case 'deck': {
      for (const group of data.deckGroups) {
        const deck = group.decks.find((candidate) => candidate.id === place.deckId);
        if (deck) return [{ label: 'Decks' }, ...group.path.map((label) => ({ label })), { label: deck.title }];
      }
      return [{ label: 'Decks' }, { label: 'Deck' }];
    }
    case 'page': {
      const trail = pageTrail(data.pages, place.pageId);
      const parents = trail.slice(0, -1).map((page) => ({ label: page.title, to: `/pages/${page.id}` }));
      return [{ label: 'Pages' }, ...parents, { label: trail.at(-1)?.title ?? 'Page' }];
    }
    case 'new-page': {
      const trail = place.parentId ? pageTrail(data.pages, place.parentId) : [];
      return [{ label: 'Pages' }, ...trail.map((page) => ({ label: page.title, to: `/pages/${page.id}` })), { label: 'Untitled' }];
    }
    case 'note':
      return [allNotes, { label: 'Note' }];
    case 'new-note':
      return [allNotes, { label: 'New note' }];
    default:
      return [{ label: plainTitles[place.screen] }];
  }
}
