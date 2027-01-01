import { useEffect, useRef } from 'react';

import type { NoteText } from './noteText';
import type { SaveStatus } from './useNoteSaver';

/** An editor of a note or a page on this page, whose text may be nowhere else where the browser has no room for drafts. */
type OpenEditor = { id: string; page: boolean; text: () => NoteText; flush: () => Promise<SaveStatus> };

const open = new Set<{ current: OpenEditor }>();

export function useOpenEditor(editor: OpenEditor) {
  const latest = useRef(editor);
  latest.current = editor;
  useEffect(() => {
    open.add(latest);
    return () => {
      open.delete(latest);
    };
  }, []);
}

/** Saves what this page's editors hold, and returns what still isn't saved. */
export async function saveOpenEditors(): Promise<{ id: string; page: boolean; text: NoteText }[]> {
  const saved = await Promise.all(
    [...open].map(async ({ current }) => {
      const status = await current.flush();
      return status === 'saved' ? [] : [{ id: current.id, page: current.page, text: current.text() }];
    }),
  );
  return saved.flat();
}
