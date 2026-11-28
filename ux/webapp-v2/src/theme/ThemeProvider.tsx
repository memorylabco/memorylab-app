import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

export type ThemeChoice = 'system' | 'light' | 'dark';

// index.html's head script reads the same key, before the first paint.
const storageKey = 'memorylab-theme';
const darkQuery = '(prefers-color-scheme: dark)';

function storedChoice(): ThemeChoice {
  try {
    const stored = localStorage.getItem(storageKey);
    return stored === 'light' || stored === 'dark' ? stored : 'system';
  } catch {
    return 'system';
  }
}

function show(choice: ThemeChoice) {
  const dark = choice === 'dark' || (choice === 'system' && window.matchMedia(darkQuery).matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

type ThemeContextValue = { choice: ThemeChoice; choose: (choice: ThemeChoice) => void };

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [choice, setChoice] = useState(storedChoice);

  useEffect(() => {
    show(choice);
    if (choice !== 'system') return;
    const media = window.matchMedia(darkQuery);
    const follow = () => show('system');
    media.addEventListener('change', follow);
    return () => media.removeEventListener('change', follow);
  }, [choice]);

  useEffect(() => {
    const takeUp = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) setChoice(storedChoice());
    };
    window.addEventListener('storage', takeUp);
    return () => window.removeEventListener('storage', takeUp);
  }, []);

  const choose = useCallback((next: ThemeChoice) => {
    try {
      localStorage.setItem(storageKey, next);
    } catch {
      // The choice still applies until the page closes.
    }
    setChoice(next);
  }, []);

  return <ThemeContext.Provider value={{ choice, choose }}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('useTheme needs a ThemeProvider above it');
  return value;
}
