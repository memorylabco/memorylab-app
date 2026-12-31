import { useLayoutEffect, useRef } from 'react';

type NavigatorWithHints = Navigator & { userAgentData?: { platform?: string } };

function onApple() {
  const platform = (navigator as NavigatorWithHints).userAgentData?.platform || navigator.platform;
  return /mac|iphone|ipad|ipod/i.test(platform);
}

// ⌘ on Apple devices, Ctrl everywhere else.
export function withShortcutKey(event: KeyboardEvent) {
  return onApple() ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
}

export function shortcutKeyLabel() {
  return onApple() ? '⌘' : 'Ctrl';
}

function isTyping(target: EventTarget | null) {
  return (
    target instanceof Element &&
    target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])') !== null
  );
}

/** Whether a dialog or a menu is open, other than `except`. A toast is a dialog too, but inside a live region, and it takes no keys. */
export const somethingOpen = (except?: Element | null) =>
  [...document.querySelectorAll('[role="menu"], [role="dialog"], [role="alertdialog"]')].some(
    (open) => open !== except && !open.closest('[aria-live]'),
  );

export type FrameShortcuts = {
  toggleSidebar: () => void;
  search: () => void;
  newNote: () => void;
};

export function useFrameShortcuts(shortcuts: FrameShortcuts) {
  const latest = useRef(shortcuts);
  latest.current = shortcuts;

  // The app is on screen before useEffect runs, and a key pressed then would be lost.
  useLayoutEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey) return;
      const key = event.key.toLowerCase();

      if (withShortcutKey(event)) {
        if (event.key === '\\' || event.code === 'Backslash') {
          event.preventDefault();
          latest.current.toggleSidebar();
        } else if (key === 'k') {
          event.preventDefault();
          latest.current.search();
        }
        return;
      }

      if (key === 'n' && !event.metaKey && !event.ctrlKey && !event.repeat && !isTyping(event.target)) {
        event.preventDefault();
        latest.current.newNote();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
