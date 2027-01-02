import { askQueue, textHash, type UngroupedNote } from '@memorylab/storage';
import { useEffect, useMemo, useRef, useState } from 'react';

import { aiFetch, useAi } from '../ai/useAi';
import { useAuth } from '../auth/AuthProvider';
import { deckChoices, type DeckChoice } from '../notes/details/choices';
import { useQuery, useStorage } from '../storage/StorageProvider';
import { readSuggestions, saveSuggestion } from './cache';
import { suggestDeck } from './suggestDeck';

export type DeckSuggestions = {
  /** The deck to offer for an ungrouped note, if the AI suggested one that is still there. */
  suggestionFor(noteId: string): DeckChoice | undefined;
  /** The decks a note can be moved to instead. */
  choices: DeckChoice[];
  online: boolean;
  off: boolean;
  hasDecks: boolean;
};

/**
 * While `asking`, asks the AI once for a deck for each ungrouped note, keeping each answer in the browser against the
 * note's text, so a note is asked about again only once its text changes. Nothing is asked while offline or with AI off.
 */
export function useDeckSuggestions(userId: string, asking: boolean): DeckSuggestions {
  const { user } = useAuth();
  const storage = useStorage();
  const ai = useAi();
  const online = ai === 'on';
  const { data: notes } = useQuery('ungroupedNotes', userId);
  const { data: decks } = useQuery('decks', userId);
  const { data: topics } = useQuery('topics', userId);
  const [cache, setCache] = useState(() => readSuggestions(userId));
  const queue = useRef<ReturnType<typeof askQueue>>(undefined);

  const hashes = useMemo(() => new Map(notes?.map((note) => [note.id, textHash(note)])), [notes]);
  const choices = useMemo(
    () => (decks && topics ? deckChoices(decks, topics).filter((choice) => choice.id !== null) : []),
    [decks, topics],
  );
  const latest = useRef({ choices, hashes, user });
  latest.current = { choices, hashes, user };

  useEffect(() => {
    const started = askQueue();
    queue.current = started;
    setCache(readSuggestions(userId));
    return () => started.stop();
  }, [userId]);

  useEffect(() => {
    const started = queue.current;
    if (!asking || !online || choices.length === 0) started?.drop();
    if (!asking || !online || !notes || !started || choices.length === 0) return;
    for (const note of notes) {
      const hash = hashes.get(note.id)!;
      if (cache[note.id]?.hash === hash) continue;
      const key = `${note.id}/${hash}`;
      started.want(key, (signal) => ask(note, hash, key, signal));
    }

    async function ask(note: UngroupedNote, hash: string, key: string, signal: AbortSignal) {
      const { choices: now, user: signedIn, hashes: current } = latest.current;
      // While a note waits its turn, it can leave Ungrouped or change, and the connection or the last deck can go.
      if (current.get(note.id) !== hash || !navigator.onLine || now.length === 0 || signedIn?.id !== userId) {
        started!.forget(key);
        return;
      }
      try {
        const send = aiFetch(storage, signedIn);
        const decksSent = now.map(({ id, title }) => ({ id: id!, title }));
        const deckId = await suggestDeck(send, note, decksSent, signal);
        // Only a failed request stays asked, as the cache holds an answer and the note's text can come back to this one.
        started!.forget(key);
        // A reply about text the note no longer has would hide the newer one's.
        if (signal.aborted || latest.current.hashes.get(note.id) !== hash) return;
        saveSuggestion(userId, note.id, { hash, deckId }, new Set(latest.current.hashes.keys()));
        setCache((last) => ({ ...last, [note.id]: { hash, deckId } }));
      } catch {
        // A failed request shows nothing; the note is asked about again the next time All notes opens.
      }
    }
  }, [asking, online, notes, hashes, choices, cache, userId, storage]);

  return {
    suggestionFor(noteId) {
      if (ai === 'off') return undefined;
      const cached = cache[noteId];
      if (!cached?.deckId || cached.hash !== hashes.get(noteId)) return undefined;
      return choices.find((choice) => choice.id === cached.deckId);
    },
    choices,
    online,
    off: ai === 'off',
    hasDecks: choices.length > 0,
  };
}
