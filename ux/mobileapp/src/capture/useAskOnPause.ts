import { changedSubstantially, MIN_WORDS, noteWords, type NoteText } from '@memorylab/core';
import { useEffect, useMemo, useRef, useState } from 'react';

import { useAiAllowed } from '@/ai/useAi';
import { useConnectivity } from './useConnectivity';

export const PAUSE_MS = 2000;

/**
 * Whether capture may send the note to the AI: with AI on, online, and never offline since capture opened.
 * Once a note has been offline, it is never sent, nor when capture opens again with it: `writtenOffline` says it was.
 */
export function useAiGate(enabled: boolean, writtenOffline = false) {
  const ai = useAiAllowed();
  const connectivity = useConnectivity();
  const [wasOffline, setWasOffline] = useState(writtenOffline);

  useEffect(() => {
    if (enabled && connectivity === 'offline') setWasOffline(true);
  }, [enabled, connectivity]);

  return {
    off: !ai,
    offline: enabled && connectivity === 'offline',
    wasOffline,
    allowed: enabled && ai && !wasOffline && connectivity === 'online',
  };
}

export type Ask<T> = (note: NoteText, signal: AbortSignal) => Promise<T>;

type Asked<T> = { note: NoteText; words: string[]; controller: AbortController; reply: Promise<T>; answered: boolean; left: boolean };

/** The text of a note its writer is done with, and the reply about it if it was asked about. */
export type Left<T> = { note: NoteText; reply?: Promise<T> };

/**
 * Asks once typing pauses, and again only when the note changes substantially. A failed ask answers nothing, and the
 * last answer stays until the next. `current` is whether that answer is for the note as it is. An ask still to be
 * answered as the screen closes is dropped, unless `leave` took it.
 */
export function useAskOnPause<T>(
  allowed: boolean,
  title: string,
  content: string,
  ask: Ask<T>,
): { answer?: T; current: boolean; leave(note: NoteText): Left<T> | undefined } {
  const [answered, setAnswered] = useState<{ answer: T; words: string[] }>();
  const words = useMemo(() => noteWords({ title, content }), [title, content]);
  const asked = useRef<Asked<T> | null>(null);
  const latest = useRef(ask);

  useEffect(() => {
    latest.current = ask;
  });

  useEffect(
    () => () => {
      if (asked.current && !asked.current.left) asked.current.controller.abort();
    },
    [],
  );

  useEffect(() => {
    const last = asked.current;
    if (last && !last.answered && (!allowed || changedSubstantially(last.words, words))) last.controller.abort();
  }, [allowed, words]);

  useEffect(() => {
    if (!allowed || words.length < MIN_WORDS) return;
    if (asked.current && !changedSubstantially(asked.current.words, words)) return;
    const timer = setTimeout(() => {
      asked.current?.controller.abort();
      const controller = new AbortController();
      const { signal } = controller;
      const note = { title, content };
      const reply = latest.current(note, signal);
      const current: Asked<T> = { note, words, controller, reply, answered: false, left: false };
      asked.current = current;
      reply.then(
        (found) => {
          current.answered = true;
          if (!signal.aborted) setAnswered({ answer: found, words });
        },
        () => {
          current.answered = true;
        },
      );
    }, PAUSE_MS);
    return () => clearTimeout(timer);
  }, [allowed, words, title, content]);

  const leave = (note: NoteText): Left<T> | undefined => {
    if (!allowed) return undefined;
    const last = asked.current;
    const leaving = noteWords(note);
    if (last && !last.controller.signal.aborted && !changedSubstantially(last.words, leaving)) {
      last.left = true;
      return { note: last.note, reply: last.reply };
    }
    // An ask dropped for a change since undone never answered for this text.
    return leaving.length >= MIN_WORDS ? { note } : undefined;
  };

  return { answer: answered?.answer, current: !!answered && !changedSubstantially(answered.words, words), leave };
}
