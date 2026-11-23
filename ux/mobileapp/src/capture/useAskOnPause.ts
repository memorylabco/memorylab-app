import { useEffect, useMemo, useRef, useState } from 'react';

import { changedSubstantially, MIN_WORDS, noteWords } from './linkSuggestions';
import { useConnectivity } from './useConnectivity';

export const PAUSE_MS = 2000;

/**
 * Whether capture may send the note to the AI: online, and never offline since capture opened.
 * Once a note has been offline, it is never sent.
 */
export function useAiGate(enabled: boolean) {
  const connectivity = useConnectivity();
  const [wasOffline, setWasOffline] = useState(false);

  useEffect(() => {
    if (enabled && connectivity === 'offline') setWasOffline(true);
  }, [enabled, connectivity]);

  return { offline: enabled && connectivity === 'offline', allowed: enabled && !wasOffline && connectivity === 'online' };
}

export type Ask<T> = (note: { title: string; content: string }, signal: AbortSignal) => Promise<T>;

type Asked = { words: string[]; controller: AbortController };

/** Asks once typing pauses, and again only when the note changes substantially. A failed ask answers nothing. */
export function useAskOnPause<T>(allowed: boolean, title: string, content: string, ask: Ask<T>): T | undefined {
  const [answer, setAnswer] = useState<T>();
  const words = useMemo(() => noteWords(title, content), [title, content]);
  const asked = useRef<Asked | null>(null);
  const latest = useRef(ask);

  useEffect(() => {
    latest.current = ask;
  });

  useEffect(() => () => asked.current?.controller.abort(), []);

  useEffect(() => {
    if (!allowed || (asked.current && changedSubstantially(asked.current.words, words))) asked.current?.controller.abort();
  }, [allowed, words]);

  useEffect(() => {
    if (!allowed || words.length < MIN_WORDS) return;
    if (asked.current && !changedSubstantially(asked.current.words, words)) return;
    const timer = setTimeout(() => {
      asked.current?.controller.abort();
      const { signal } = (asked.current = { words, controller: new AbortController() }).controller;
      latest.current({ title, content }, signal).then(
        (found) => {
          if (!signal.aborted) setAnswer(found);
        },
        () => {},
      );
    }, PAUSE_MS);
    return () => clearTimeout(timer);
  }, [allowed, words, title, content]);

  return answer;
}
