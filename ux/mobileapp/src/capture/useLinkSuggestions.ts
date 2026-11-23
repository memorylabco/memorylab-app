import { useEffect, useMemo, useRef, useState } from 'react';

import { useAuth } from '@/auth/AuthProvider';
import { appDatabase } from '@/storage/database';
import { useUserId } from '@/storage/useContent';

import { changedSubstantially, MIN_WORDS, noteWords, suggestLinks, type Complete, type LinkedNote } from './linkSuggestions';
import { useConnectivity } from './useConnectivity';

export const PAUSE_MS = 2000;

type Ask = { words: string[]; controller: AbortController };

/**
 * Suggests links to the user's notes once typing pauses, while the phone is online.
 * Once a note has been offline, it is never sent.
 */
export function useLinkSuggestions(enabled: boolean, title: string, content: string) {
  const auth = useAuth();
  const userId = useUserId();
  const connectivity = useConnectivity();
  const [suggestions, setSuggestions] = useState<LinkedNote[]>([]);
  const [wasOffline, setWasOffline] = useState(false);
  const words = useMemo(() => noteWords(title, content), [title, content]);
  const asked = useRef<Ask | null>(null);

  useEffect(() => () => asked.current?.controller.abort(), []);

  useEffect(() => {
    if (enabled && connectivity === 'offline') setWasOffline(true);
  }, [enabled, connectivity]);

  useEffect(() => {
    if (wasOffline || (asked.current && changedSubstantially(asked.current.words, words))) asked.current?.controller.abort();
  }, [wasOffline, words]);

  useEffect(() => {
    if (!enabled || wasOffline || connectivity !== 'online' || words.length < MIN_WORDS) return;
    if (asked.current && !changedSubstantially(asked.current.words, words)) return;
    const timer = setTimeout(() => {
      asked.current?.controller.abort();
      const { signal } = (asked.current = { words, controller: new AbortController() }).controller;
      const complete: Complete = async (preset, prompt) => {
        // The signal reaches fetch, so a note is not sent if capture stops wanting links while the sign-in refreshes.
        const response = await auth.authorizedFetch('/ai/completion', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages: [{ role: 'user', content: prompt }], preset }),
          signal,
        });
        if (!response.ok) throw new Error(`Completion failed with ${response.status}`);
        return ((await response.json()) as { text?: string }).text ?? '';
      };
      suggestLinks(appDatabase(), userId, { title, content }, complete).then(
        (found) => {
          if (!signal.aborted) setSuggestions(found);
        },
        () => {},
      );
    }, PAUSE_MS);
    return () => clearTimeout(timer);
  }, [enabled, wasOffline, connectivity, words, title, content, userId, auth]);

  return { offline: enabled && connectivity === 'offline', suggestions };
}
