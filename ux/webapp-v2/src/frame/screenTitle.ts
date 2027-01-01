import { useEffect, useLayoutEffect } from 'react';
import { useLocation } from 'react-router';

import { useSettingsOpen } from './screenLocation';

const named = (screen: string) => `${screen} · Memory Lab`;

/** Names the screen in the browser's title, once its name is known and while Settings isn't over it. */
export function useScreenTitle(screen: string | undefined) {
  const { pathname } = useLocation();
  const covered = useSettingsOpen();
  useEffect(() => {
    if (screen !== undefined && !covered) document.title = named(screen);
  }, [screen, pathname, covered]);
}

/** Names Settings in the browser's title, until it closes and the screen beneath names itself again. */
export function useSettingsTitle() {
  useEffect(() => {
    document.title = named('Settings');
  }, []);
}

/** Names the kind of screen at each address, until the screen gives a name of its own. */
export function useKindTitle(kind: string) {
  const { pathname } = useLocation();
  const covered = useSettingsOpen();
  // Every layout effect runs before the screen's own effect.
  useLayoutEffect(() => {
    if (!covered) document.title = named(kind);
  }, [kind, pathname, covered]);
}
