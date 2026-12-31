import { useEffect, useState, useSyncExternalStore } from 'react';

import { releaseServed } from './release';

// Every script and style is named after its content, so a release takes away the ones of the release before.
let replaced = false;
let asking: Promise<boolean> | undefined;
const listeners = new Set<() => void>();

/** Says a file of this page's release couldn't be fetched, and resolves to whether that is because another replaced it. */
export function unfetched(): Promise<boolean> {
  return (asking ??= releaseServed().then((served) => {
    asking = undefined;
    if (served !== 'other') return false;
    replaced = true;
    for (const listener of listeners) listener();
    return true;
  }));
}

/** Whether a file this page needed is gone, as another release has replaced this one. */
export const useReplaced = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => replaced,
  );

/** Why a part of the app couldn't be fetched, once that is known. */
export function useWhyUnfetched(): 'replaced' | 'connection' | undefined {
  const [why, setWhy] = useState<'replaced' | 'connection'>();
  useEffect(() => {
    let left = false;
    void unfetched().then((gone) => !left && setWhy(gone ? 'replaced' : 'connection'));
    return () => {
      left = true;
    };
  }, []);
  return why;
}

/** Hears of the app's style, and every part of it fetched when it's needed, that can't be fetched. */
export function watchFetches(): () => void {
  const onError = () => void unfetched();
  window.addEventListener('vite:preloadError', onError);
  // The style is fetched before the app starts, and index.html marks one that failed.
  if (document.querySelector('link[data-missed]')) onError();
  return () => window.removeEventListener('vite:preloadError', onError);
}
