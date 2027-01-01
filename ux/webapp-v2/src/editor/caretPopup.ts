import type { Editor } from '@tiptap/core';
import { useEffect, useLayoutEffect, useState, type CSSProperties, type RefObject } from 'react';

const GAP = 8;
const MARGIN = 16;
const MAX_HEIGHT = 480;

/**
 * Where a popup about the text typed from `from` to the caret at `to` goes: below the caret where it fits, or else on
 * the side with more room, its list scrolling. Hidden until it has been measured.
 */
export function useCaretPopupPlace(
  editor: Editor,
  { from, to }: { from: number; to: number },
  popup: RefObject<HTMLElement | null>,
  list: RefObject<HTMLElement | null>,
): CSSProperties {
  const [place, setPlace] = useState<CSSProperties>({ visibility: 'hidden' });
  useLayoutEffect(() => {
    const measure = () => {
      let caret: { left: number; top: number; bottom: number };
      let start: { left: number; top: number };
      try {
        caret = editor.view.coordsAtPos(to);
        start = editor.view.coordsAtPos(from);
      } catch {
        return;
      }
      if (!popup.current || !list.current) return;
      // The height the popup would take with its list unscrolled.
      const height = popup.current.offsetHeight - list.current.clientHeight + list.current.scrollHeight;
      const width = popup.current.offsetWidth;
      const below = window.innerHeight - MARGIN - caret.bottom - GAP;
      const above = caret.top - GAP - MARGIN;
      const onTop = height > below && above > below;
      const maxHeight = Math.min(MAX_HEIGHT, onTop ? above : below);
      const top = onTop ? caret.top - GAP - Math.min(height, maxHeight) : caret.bottom + GAP;
      // Lined up with the start of what is typed while that stays on the caret's line.
      const anchor = start.top === caret.top ? start.left : caret.left;
      const left = Math.max(MARGIN, Math.min(anchor, window.innerWidth - MARGIN - width));
      setPlace((last) => (last.top === top && last.left === left && last.maxHeight === maxHeight ? last : { top, left, maxHeight }));
    };
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  });
  return { position: 'fixed', ...place };
}

/** Names the list and the option the editor's keys move to, as the editor keeps the focus, and keeps that option in view. */
export function useActiveOption(editor: Editor, listId: string, optionId: string | undefined) {
  useEffect(() => {
    const dom = editor.view.dom;
    dom.setAttribute('aria-controls', listId);
    if (optionId) dom.setAttribute('aria-activedescendant', optionId);
    else dom.removeAttribute('aria-activedescendant');
    // jsdom has no scrollIntoView.
    if (optionId) document.getElementById(optionId)?.scrollIntoView?.({ block: 'nearest' });
    return () => {
      dom.removeAttribute('aria-controls');
      dom.removeAttribute('aria-activedescendant');
    };
  });
}
