import * as SecureStore from 'expo-secure-store';
import { useEffect, useState } from 'react';

// Home shows what the phone's own latest note connects to, so it is kept on the phone, not synced.
const key = 'latestCapture';

const listeners = new Set<(noteId: string | null) => void>();
let writes = 0;

function tell(noteId: string | null) {
  for (const listener of listeners) listener(noteId);
}

/** Remembers the note just made on the phone, in place of the one before. */
export async function rememberCapture(noteId: string): Promise<void> {
  writes += 1;
  tell(noteId);
  await SecureStore.setItemAsync(key, noteId);
}

export async function forgetCapture(): Promise<void> {
  writes += 1;
  tell(null);
  await SecureStore.deleteItemAsync(key);
}

/** The latest note made on the phone, until it is forgotten: null while it is read, or if the phone couldn't. */
export function useLatestCapture(): string | null {
  const [noteId, setNoteId] = useState<string | null>(null);
  useEffect(() => {
    listeners.add(setNoteId);
    const writesBefore = writes;
    SecureStore.getItemAsync(key)
      .then((stored) => {
        // A read that began before a write would bring back the note it replaced.
        if (writes === writesBefore) setNoteId(stored);
      })
      .catch(() => {});
    return () => {
      listeners.delete(setNoteId);
    };
  }, []);
  return noteId;
}
