import { useEffect, useLayoutEffect } from 'react';
import { useLocation } from 'react-router';

const named = (screen: string) => `${screen} · Memory Lab`;

/** Names the screen in the browser's title, once its name is known. */
export function useScreenTitle(screen: string | undefined) {
  const { pathname } = useLocation();
  useEffect(() => {
    if (screen !== undefined) document.title = named(screen);
  }, [screen, pathname]);
}

/** Names the kind of screen at each address, until the screen gives a name of its own. */
export function useKindTitle(kind: string) {
  const { pathname } = useLocation();
  // Every layout effect runs before the screen's own effect.
  useLayoutEffect(() => {
    document.title = named(kind);
  }, [kind, pathname]);
}
