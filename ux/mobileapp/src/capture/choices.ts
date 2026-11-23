import { decks, tags } from '@/storage/content';
import type { Database } from '@/storage/database';

import type { DeckOption } from './NoteForm';

export function noteChoices(db: Database, userId: string) {
  const deckOptions: DeckOption[] = decks(db, userId).map((deck) => ({
    id: deck.id,
    title: typeof deck.title === 'string' ? deck.title : '',
    color: (deck.customization as { color?: string } | undefined)?.color,
  }));
  return { decks: deckOptions, tags: tags(db, userId) };
}
