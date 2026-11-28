// jsdom has no matchMedia, so tests stand in for the system's light or dark setting.
export function fakeSystemColorScheme(initial: 'light' | 'dark') {
  let scheme = initial;
  const listeners = new Set<(event: MediaQueryListEvent) => void>();
  const query = '(prefers-color-scheme: dark)';

  const list = {
    get matches() {
      return scheme === 'dark';
    },
    media: query,
    onchange: null,
    addEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => listeners.delete(listener),
    addListener: (listener: (event: MediaQueryListEvent) => void) => listeners.add(listener),
    removeListener: (listener: (event: MediaQueryListEvent) => void) => listeners.delete(listener),
    dispatchEvent: () => true,
  };

  window.matchMedia = ((media: string) => {
    if (media !== query) throw new Error(`Unexpected media query ${media}`);
    return list as unknown as MediaQueryList;
  }) as typeof window.matchMedia;

  return {
    set(next: 'light' | 'dark') {
      scheme = next;
      for (const listener of listeners) listener({ matches: next === 'dark', media: query } as MediaQueryListEvent);
    },
  };
}
