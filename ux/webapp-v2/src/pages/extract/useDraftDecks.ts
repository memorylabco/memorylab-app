import { askQueue } from '@memorylab/storage';
import { useEffect, useMemo, useRef, useState } from 'react';

import { aiFetch } from '../../ai/useAi';
import { useAuth } from '../../auth/AuthProvider';
import { contentApiUrl } from '../../auth/config';
import { deckChoices, type DeckChoice } from '../../notes/details/choices';
import { useQuery, useStorage } from '../../storage/StorageProvider';
import { suggestDeck } from '../../suggestions/suggestDeck';
import type { KeptDraft } from './useExtraction';

const unanswered = (draft: KeptDraft) => draft.deckId === undefined && !draft.submitted;

/**
 * Asks the AI once for a deck for each draft without an answer, and hands each to `onAnswer`, null for no deck. Nothing
 * is asked while offline, and a request that failed is made again only once the connection comes back.
 */
export function useDraftDecks(
  userId: string,
  online: boolean,
  drafts: KeptDraft[] | undefined,
  onAnswer: (draftId: string, deckId: string | null) => void,
) {
  const { user } = useAuth();
  const storage = useStorage();
  const { data: decks } = useQuery('decks', userId);
  const { data: topics } = useQuery('topics', userId);
  const [failed, setFailed] = useState<string[]>([]);
  const queue = useRef<ReturnType<typeof askQueue>>(undefined);
  const choices = useMemo(
    () => (decks && topics ? deckChoices(decks, topics).filter((choice) => choice.id !== null) : []),
    [decks, topics],
  );
  const signedIn = user?.id === userId ? user : undefined;
  const latest = useRef({ choices, drafts, signedIn, onAnswer });
  latest.current = { choices, drafts, signedIn, onAnswer };

  useEffect(() => {
    if (!online) return;
    const started = askQueue();
    queue.current = started;
    setFailed([]);
    return () => {
      queue.current = undefined;
      started.stop();
    };
  }, [online, userId]);

  useEffect(() => {
    const started = queue.current;
    if (!started || choices.length === 0) return;
    for (const { id } of drafts?.filter(unanswered) ?? []) started.want(id, (signal) => ask(id, signal));

    async function ask(id: string, signal: AbortSignal) {
      const { choices: now, drafts: left, signedIn } = latest.current;
      // A draft can be saved or discarded, and the last deck archived, while it waits its turn.
      const draft = left?.find((each) => each.id === id && unanswered(each));
      if (!draft || !signedIn || now.length === 0) return started!.forget(id);
      try {
        const sent = now.map(({ id, title }) => ({ id: id!, title }));
        const deckId = await suggestDeck(aiFetch(storage, signedIn), draft, sent, signal);
        if (signal.aborted) return;
        // An answer is dropped while the draft is being saved, and wanted again if that fails.
        started!.forget(id);
        latest.current.onAnswer(id, deckId);
      } catch {
        if (!signal.aborted) setFailed((last) => [...last, id]);
      }
    }
  }, [online, drafts, choices]);

  return {
    /** The deck the draft is saved in: none while offline, unless it was already sent to be saved in one. */
    deckOf: (draft: KeptDraft): DeckChoice | undefined =>
      online || draft.submitted ? choices.find((choice) => choice.id === draft.deckId) : undefined,
    suggesting: (draft: KeptDraft) =>
      online && choices.length > 0 && unanswered(draft) && !failed.includes(draft.id),
  };
}
