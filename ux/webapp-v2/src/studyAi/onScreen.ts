import { useEffect } from 'react';

/** A note's title and markdown, or a page's title and TipTap JSON as text, as its editor holds them. */
export type TextOnScreen = { title: string; content: string };

type Reader = () => TextOnScreen;

// Editors save after a pause in typing, or not at all while a conflict waits, so storage can lag what's on screen.
const readers = new Map<string, Reader>();

/** Lets Study AI read a note or page as its open editor shows it. `read` must stay the same function. */
export function useTextOnScreen(id: string, read: Reader) {
  useEffect(() => {
    readers.set(id, read);
    return () => {
      if (readers.get(id) === read) readers.delete(id);
    };
  }, [id, read]);
}

/** The document's text in its open editor, if one is open in this tab. */
export const textOnScreen = (id: string): TextOnScreen | undefined => readers.get(id)?.();
