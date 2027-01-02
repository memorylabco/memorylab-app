import { askQueue, textHash, ungroupedNotes, type Database, type UngroupedNote } from '@memorylab/storage';
import { useIsFocused } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useAiConnectivity, useAiFetch } from '@/ai/useAi';
import { suggestForCapture } from '@/capture/captureSuggest';
import { deckChoices, type DeckChoice } from '@/decks/library';
import { appDatabase } from '@/storage/appDatabase';
import { useContent, useUserId } from '@/storage/useContent';

import { keepSuggestion, keptSuggestions } from './keptSuggestions';

const none: UngroupedNote[] = [];

export type DeckSuggestions = {
  /** The deck to offer for an ungrouped note, if the AI suggested one that is still there. */
  suggestionFor(noteId: string): DeckChoice | undefined;
  offline: boolean;
  off: boolean;
  hasDecks: boolean;
};

/**
 * While the ungrouped notes are `shown`, asks the AI once for a deck for each, keeping each answer on the phone against
 * the note's text. Nothing is asked while offline or with AI off, or while another screen covers the list.
 */
export function useDeckSuggestions(shown: boolean): DeckSuggestions {
  const aiFetch = useAiFetch();
  const userId = useUserId();
  const focused = useIsFocused();
  const connectivity = useAiConnectivity();
  const notes = useContent(useCallback((db: Database, userId: string) => (shown ? ungroupedNotes(db, userId) : none), [shown]));
  const choices = useContent(deckChoices);
  const [kept, setKept] = useState(() => keptSuggestions(appDatabase(), userId));
  const queue = useRef<ReturnType<typeof askQueue>>(undefined);

  const hashes = useMemo(() => new Map(notes.map((note) => [note.id, textHash(note)])), [notes]);
  const hasDecks = choices.length > 0;
  const asking = shown && focused && connectivity === 'online' && hasDecks;
  const latest = useRef({ aiFetch, asking, choices, hashes });

  useEffect(() => {
    latest.current = { aiFetch, asking, choices, hashes };
  });

  useEffect(() => {
    const started = askQueue();
    queue.current = started;
    return () => started.stop();
  }, [userId]);

  useEffect(() => {
    const started = queue.current!;
    if (!asking) return started.drop();
    for (const note of notes) {
      const hash = hashes.get(note.id)!;
      if (kept.get(note.id)?.hash === hash) continue;
      const key = `${note.id}/${hash}`;
      started.want(key, (signal) => ask(note, hash, key, signal));
    }

    async function ask(note: UngroupedNote, hash: string, key: string, signal: AbortSignal) {
      const { aiFetch, asking, choices, hashes } = latest.current;
      // While a note waits its turn, it can leave Ungrouped or change.
      if (!asking || hashes.get(note.id) !== hash) return started.forget(key);
      try {
        const { id: noteId, title, content } = note;
        const { deckId } = await suggestForCapture(aiFetch, { noteId, title, content, decks: choices, tags: [] }, signal);
        // Only a failed request stays asked, as an answer is kept and the note's text can come back to this one.
        started.forget(key);
        if (signal.aborted || !keepSuggestion(appDatabase(), userId, noteId, { hash, deckId })) return;
        setKept((current) => new Map(current).set(noteId, { hash, deckId }));
      } catch {
        // A failed request shows nothing; the note is asked about again the next time All notes opens.
      }
    }
  }, [asking, notes, hashes, kept, userId]);

  return {
    suggestionFor(noteId) {
      if (connectivity === 'off') return undefined;
      const suggestion = kept.get(noteId);
      if (!suggestion?.deckId || suggestion.hash !== hashes.get(noteId)) return undefined;
      return choices.find((choice) => choice.id === suggestion.deckId);
    },
    offline: connectivity === 'offline',
    off: connectivity === 'off',
    hasDecks,
  };
}
