import { useEffect, useMemo, useRef, useState } from 'react';

import { useOnline } from '../frame/frameData';
import { MIN_WORDS } from '../linkPicker/notes';

const pause = 2000;

/** The words of a note that decide its suggestions; links are left out, so adding one doesn't count as a change. */
export function noteWords(title: string, markdown: string): string[] {
  return `${title} ${markdown.replace(/\[\[[^\]]*\]\]/g, ' ')}`
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** A change is substantial when at least a fifth of the words, and at least three, were added or removed. */
function changedSubstantially(before: string[], after: string[]): boolean {
  const counts = new Map<string, number>();
  for (const word of before) counts.set(word, (counts.get(word) ?? 0) + 1);
  for (const word of after) counts.set(word, (counts.get(word) ?? 0) - 1);
  let changed = 0;
  for (const count of counts.values()) changed += Math.abs(count);
  return changed >= Math.max(MIN_WORDS, Math.ceil(Math.max(before.length, after.length) / 5));
}

/** Whether the note may be sent to the AI: online, and never offline since it was opened, as on the phone. */
export function useAiAllowed(): boolean {
  const online = useOnline();
  const [wasOffline, setWasOffline] = useState(!online);
  useEffect(() => {
    if (!online) setWasOffline(true);
  }, [online]);
  return online && !wasOffline;
}

type NoteText = { title: string; content: string };

export type Ask<T> = (note: NoteText, signal: AbortSignal) => Promise<T>;

type Asked = { words: string[]; controller: AbortController };

/**
 * Asks once typing pauses, and again only when the note changes substantially. A failed ask answers nothing, and nor
 * does one about text `read` shows has since changed substantially.
 */
export function useAskOnPause<T>(
  allowed: boolean,
  { title, content }: NoteText,
  read: () => NoteText,
  ask: Ask<T>,
): T | undefined {
  const [answer, setAnswer] = useState<T>();
  const words = useMemo(() => noteWords(title, content), [title, content]);
  const asked = useRef<Asked | null>(null);
  const latest = useRef({ ask, read });

  useEffect(() => {
    latest.current = { ask, read };
  });

  useEffect(() => () => asked.current?.controller.abort(), []);

  // A reply about text since rewritten, or sent before the connection went, speaks for nothing on screen.
  useEffect(() => {
    if (!allowed || (asked.current && changedSubstantially(asked.current.words, words))) asked.current?.controller.abort();
  }, [allowed, words]);

  useEffect(() => {
    if (!allowed || words.length < MIN_WORDS) return;
    if (asked.current && !changedSubstantially(asked.current.words, words)) return;
    const timer = setTimeout(() => {
      asked.current?.controller.abort();
      const { signal } = (asked.current = { words, controller: new AbortController() }).controller;
      latest.current.ask({ title, content }, signal).then(
        (found) => {
          // The editor can hold text the screen hasn't drawn yet.
          const now = latest.current.read();
          if (!signal.aborted && !changedSubstantially(words, noteWords(now.title, now.content))) setAnswer(found);
        },
        () => {},
      );
    }, pause);
    return () => clearTimeout(timer);
  }, [allowed, words, title, content]);

  return answer;
}
