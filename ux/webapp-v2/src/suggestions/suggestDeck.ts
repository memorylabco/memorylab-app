import { stripNoteLinks } from '@memorylab/core';

import type { AuthorisedFetch } from '../auth/authorisedFetch';

export type NoteText = { title: string; content: string };

/**
 * Asks the content API's capture-suggest preset, as the phone does while you write, for the one deck the note belongs
 * in. It asks for no card and offers no tags, so the reply is short. The API returns only a deck id it was sent.
 */
export async function suggestDeck(
  send: AuthorisedFetch,
  note: NoteText,
  decks: { id: string; title: string }[],
  signal: AbortSignal,
): Promise<string | null> {
  const response = await send('/ai/completion', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      preset: 'capture-suggest',
      capture: { kind: null, title: note.title, content: stripNoteLinks(note.content), decks, tags: [] },
    }),
    signal,
  });
  if (!response.ok) throw new Error(`capture-suggest failed with ${response.status}`);
  const { text } = (await response.json()) as { text?: unknown };
  const reply = JSON.parse(typeof text === 'string' ? text : 'null') as { deckId?: unknown } | null;
  return typeof reply?.deckId === 'string' ? reply.deckId : null;
}
