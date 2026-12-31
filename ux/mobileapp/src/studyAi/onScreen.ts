import type { ShownText } from '@memorylab/agent/screenContext';
import { useEffect, useRef } from 'react';

type Reader = () => Promise<ShownText>;

// The form open on each note, which can hold what isn't saved, or what another device has changed since it opened.
const readers = new Map<string, Reader>();

/** Lets Study AI read a note as its open form shows it. */
export function useShownOnScreen(noteId: string | undefined, read: Reader) {
  const latest = useRef(read);
  latest.current = read;
  useEffect(() => {
    if (!noteId) return;
    const reader = () => latest.current();
    readers.set(noteId, reader);
    return () => {
      if (readers.get(noteId) === reader) readers.delete(noteId);
    };
  }, [noteId]);
}

/** Waits for every open form to hold and keep the last words dictated into it, before a change opens it again. */
export const formsSettled = () => Promise.allSettled([...readers.values()].map((read) => read()));

/** The note's title and text in its open form, once they have settled, or undefined if no form is open on it. */
export const shownOnScreen = async (noteId: string): Promise<ShownText | undefined> => readers.get(noteId)?.();
