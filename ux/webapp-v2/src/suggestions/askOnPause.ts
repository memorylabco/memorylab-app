import { changedSubstantially, MIN_WORDS, noteWords, type NoteText } from '@memorylab/core';
import { useEffect, useMemo, useRef, useState } from 'react';

import { useAi } from '../ai/useAi';
import { useOnline } from '../frame/frameData';

const pause = 2000;

/** Whether the note may be sent to the AI: with AI on, online, and never offline since it was opened, as on the phone. */
export function useAiAllowed(): boolean {
  const online = useOnline();
  const [wasOffline, setWasOffline] = useState(!online);
  useEffect(() => {
    if (!online) setWasOffline(true);
  }, [online]);
  return useAi() === 'on' && !wasOffline;
}

export type Ask<T> = (note: NoteText, signal: AbortSignal) => Promise<T>;

type Asked<T> = { note: NoteText; words: string[]; controller: AbortController; reply: Promise<T>; answered: boolean; failed: boolean; left: boolean };

/** The text of a note as it was left, with the reply to the ask about it, if it was asked. The screen may have used that reply. */
export type Left<T> = { note: NoteText; reply?: Promise<T> };

/**
 * Asks once typing pauses, and again only when the note changes substantially. A failed ask answers nothing, and nor
 * does one about text `read` shows has since changed substantially. `least` is how many words a note is asked about with,
 * and how many must change. As the screen goes, an ask still to be made, or its
 * reply, whether or not it has come, is handed to `onLeave`, though asking wasn't `allowed` yet, or dropped without it.
 */
export function useAskOnPause<T>(
  allowed: boolean,
  { title, content }: NoteText,
  read: () => NoteText,
  ask: Ask<T>,
  onLeave?: (left: Left<T>) => void,
  least = { fewest: MIN_WORDS, change: MIN_WORDS },
): T | undefined {
  const { fewest, change } = least;
  const changed = (before: string[], after: string[]) => changedSubstantially(before, after, change);
  const [answer, setAnswer] = useState<T>();
  const words = useMemo(() => noteWords({ title, content }), [title, content]);
  const asked = useRef<Asked<T> | null>(null);
  const latest = useRef({ ask, read, onLeave });

  useEffect(() => {
    latest.current = { ask, read, onLeave };
  });

  useEffect(
    () => () => {
      const { read, onLeave } = latest.current;
      const last = asked.current;
      if (onLeave) {
        const note = read();
        const words = noteWords(note);
        // An ask dropped for a change since undone never answered for this text.
        if (last && !last.controller.signal.aborted && !changed(last.words, words)) {
          // An answer can come too late for the screen to have used it, so `onLeave` gets one that has come too.
          if (last.failed) return;
          last.left = true;
          return onLeave({ note: last.note, reply: last.reply });
        } else if (words.length >= fewest) onLeave({ note });
      }
      last?.controller.abort();
    },
    [],
  );

  // A reply about text since rewritten, or sent before the connection went, speaks for nothing on screen.
  useEffect(() => {
    const last = asked.current;
    if (last && !last.answered && (!allowed || changed(last.words, words))) last.controller.abort();
  }, [allowed, words]);

  useEffect(() => {
    if (!allowed || words.length < fewest) return;
    if (asked.current && !changed(asked.current.words, words)) return;
    const timer = setTimeout(() => {
      asked.current?.controller.abort();
      const controller = new AbortController();
      const note = { title, content };
      const reply = latest.current.ask(note, controller.signal);
      const current: Asked<T> = { note, words, controller, reply, answered: false, failed: false, left: false };
      asked.current = current;
      reply.then(
        (found) => {
          current.answered = true;
          if (controller.signal.aborted || current.left) return;
          // The editor can hold text the screen hasn't drawn yet.
          const now = latest.current.read();
          if (!changed(words, noteWords(now))) setAnswer(found);
        },
        () => {
          current.answered = true;
          current.failed = true;
        },
      );
    }, pause);
    return () => clearTimeout(timer);
  }, [allowed, words, title, content]);

  return answer;
}
