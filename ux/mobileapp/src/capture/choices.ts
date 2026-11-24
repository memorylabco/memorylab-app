import { decks, getDocument, tags } from '@/storage/content';
import type { Database } from '@/storage/database';

import type { DeckOption } from './NoteForm';

// A note in an archived deck shows that deck, not Ungrouped.
export function noteChoices(db: Database, userId: string, noteDeckId?: unknown) {
  const offered = decks(db, userId);
  const noteDeck = typeof noteDeckId === 'string' ? getDocument(db, userId, noteDeckId) : undefined;
  if (noteDeck?.contentType === 'deck' && noteDeck.isArchived === true) offered.push(noteDeck);
  const deckOptions: DeckOption[] = offered.map((deck) => ({
    id: deck.id,
    title: typeof deck.title === 'string' ? deck.title : '',
    color: (deck.customization as { color?: string } | undefined)?.color,
  }));
  return { decks: deckOptions, tags: tags(db, userId) };
}
