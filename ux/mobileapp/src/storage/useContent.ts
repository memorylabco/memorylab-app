import type { Database } from '@memorylab/storage';
import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';

import { useAuth } from '@/auth/AuthProvider';

import { appDatabase } from './appDatabase';

// Screens read storage synchronously, so a write only has to tell them to read again.
let version = 0;
const listeners = new Set<() => void>();
const writeListeners = new Set<() => void>();

/** Tells the screens to read again, after a write that didn't come from them. */
export function contentChanged() {
  version += 1;
  for (const listener of listeners) listener();
}

export function onLocalWrite(listener: () => void) {
  writeListeners.add(listener);
  return () => {
    writeListeners.delete(listener);
  };
}

/** Tells the screens to read again and sync to push, after a write made outside `useWrite`. */
export function contentWritten() {
  contentChanged();
  for (const listener of writeListeners) listener();
}

/** Calls the listener after every write, from the screens or from a sync. */
export function onContentChanged(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useUserId() {
  return useAuth().user?.id ?? '';
}

export function useContent<T>(read: (db: Database, userId: string) => T): T {
  // The memo is keyed on writes and focus, which the compiler can't see.
  'use no memo';
  const userId = useUserId();
  const written = useSyncExternalStore(onContentChanged, () => version);
  const [focused, setFocused] = useState(0);
  useFocusEffect(useCallback(() => setFocused((count) => count + 1), []));
  return useMemo(() => read(appDatabase(), userId), [read, userId, written, focused]);
}

export type Change<T> = (db: Database, userId: string) => T;

export function useWrite() {
  const userId = useUserId();
  return <T,>(change: Change<T>): T => {
    const result = change(appDatabase(), userId);
    contentWritten();
    return result;
  };
}
