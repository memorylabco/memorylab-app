import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';

import { useAuth } from '@/auth/AuthProvider';

import { appDatabase, type Database } from './database';

// Screens read storage synchronously, so a write only has to tell them to read again.
let version = 0;
const listeners = new Set<() => void>();

function changed() {
  version += 1;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useUserId() {
  return useAuth().user?.id ?? '';
}

export function useContent<T>(read: (db: Database, userId: string) => T): T {
  // The memo is keyed on writes and focus, which the compiler can't see.
  'use no memo';
  const userId = useUserId();
  const written = useSyncExternalStore(subscribe, () => version);
  const [focused, setFocused] = useState(0);
  useFocusEffect(useCallback(() => setFocused((count) => count + 1), []));
  return useMemo(() => read(appDatabase(), userId), [read, userId, written, focused]);
}

export type Change<T> = (db: Database, userId: string) => T;

export function useWrite() {
  const userId = useUserId();
  return <T,>(change: Change<T>): T => {
    const result = change(appDatabase(), userId);
    changed();
    return result;
  };
}
