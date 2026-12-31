import type { ContentDocument } from '@memorylab/core';
import { decks, getDocument, tags, type Database } from '@memorylab/storage';

import type { DeckOption } from './NoteForm';

export const deckOption = (deck: ContentDocument): DeckOption => ({
  id: deck.id,
  title: typeof deck.title === 'string' ? deck.title : '',
  color: (deck.customization as { color?: string } | undefined)?.color,
});

// A note in an archived deck shows that deck, not Ungrouped.
export function noteChoices(db: Database, userId: string, noteDeckId?: unknown) {
  const offered = decks(db, userId);
  const noteDeck = typeof noteDeckId === 'string' ? getDocument(db, userId, noteDeckId) : undefined;
  if (noteDeck?.contentType === 'deck' && noteDeck.isArchived === true) offered.push(noteDeck);
  return { decks: offered.map(deckOption), tags: tags(db, userId) };
}
