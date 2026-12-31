import { useSyncExternalStore } from 'react';

function onResize(changed: () => void) {
  window.addEventListener('resize', changed);
  return () => window.removeEventListener('resize', changed);
}

/** Whether the window is narrower than `width` CSS pixels, as a `max-width` media query measures it. */
export const useNarrowerThan = (width: number) => useSyncExternalStore(onResize, () => window.innerWidth < width);
