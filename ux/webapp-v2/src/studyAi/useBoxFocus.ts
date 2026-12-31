import { useLayoutEffect, type RefObject } from 'react';

/**
 * Puts the cursor in the box as it opens and whenever `opened` changes, before the browser hands over the next key,
 * unless the user is typing somewhere by then.
 */
export function useBoxFocus(box: RefObject<HTMLElement | null>, opened: unknown[]) {
  useLayoutEffect(() => {
    const focus = () => {
      const active = document.activeElement;
      if (active && active !== document.body && active.matches('input, textarea, [contenteditable="true"]')) return;
      box.current?.focus();
    };
    focus();
    // A dialog it was opened from gives the focus back as it closes.
    const later = setTimeout(focus);
    return () => clearTimeout(later);
  }, opened);
}
