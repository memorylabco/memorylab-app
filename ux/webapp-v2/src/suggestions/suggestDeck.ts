import type { AuthorisedFetch } from '../auth/authorisedFetch';
import { suggestForCapture } from './captureSuggest';

export type NoteText = { title: string; content: string };

/** Asks for the one deck the note belongs in, with no card and no tags, so the reply is short. */
export async function suggestDeck(
  send: AuthorisedFetch,
  { id, title, content }: NoteText & { id: string },
  decks: { id: string; title: string }[],
  signal: AbortSignal,
): Promise<string | null> {
  return (await suggestForCapture(send, { kind: null, noteId: id, title, content, decks, tags: [] }, signal)).deckId;
}
