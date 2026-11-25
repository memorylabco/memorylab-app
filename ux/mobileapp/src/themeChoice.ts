import * as SecureStore from 'expo-secure-store';
import { useEffect, useState } from 'react';
import { Appearance, AppState } from 'react-native';

export type ThemeChoice = 'system' | 'light' | 'dark';

export const themeNames: Record<ThemeChoice, string> = { system: 'System', light: 'Light', dark: 'Dark' };

// The web has no theme setting, so the choice is kept on the phone, not synced.
const key = 'theme';

const listeners = new Set<(choice: ThemeChoice) => void>();
let writes = 0;

const isChoice = (value: string | null): value is ThemeChoice => value === 'system' || value === 'light' || value === 'dark';

// iOS and Android draw the app's native views in it too, and useColorScheme returns it.
function apply(choice: ThemeChoice) {
  Appearance.setColorScheme(choice === 'system' ? 'unspecified' : choice);
  for (const listener of listeners) listener(choice);
}

async function readThemeChoice() {
  const writesBefore = writes;
  const stored = await SecureStore.getItemAsync(key);
  // A read that began before a choice was written would apply the old theme.
  if (writes === writesBefore) apply(isChoice(stored) ? stored : 'system');
}

export async function chooseTheme(choice: ThemeChoice): Promise<void> {
  await SecureStore.setItemAsync(key, choice);
  writes += 1;
  apply(choice);
}

/** The theme chosen, applied once read: undefined while it is read, null if the phone couldn't read it. */
export function useThemeChoice(): ThemeChoice | null | undefined {
  const [choice, setChoice] = useState<ThemeChoice | null>();
  useEffect(() => {
    const listener = (chosen: ThemeChoice) => setChoice(chosen);
    listeners.add(listener);
    const read = () => readThemeChoice().catch(() => setChoice((chosen) => chosen ?? null));
    void read();
    // A store the phone couldn't read may be readable once the app is back in front.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void read();
    });
    return () => {
      listeners.delete(listener);
      subscription.remove();
    };
  }, []);
  return choice;
}
