import * as SecureStore from 'expo-secure-store';
import { useEffect, useState } from 'react';

// Hiding Home's merge card leaves the offer on the note, so only this phone remembers it.
const key = 'hiddenMergeOffer';

const listeners = new Set<(connectionId: string | null) => void>();
let writes = 0;

/** Hides Home's card for the merge offer, in place of the one hidden before. */
export async function hideMergeOffer(connectionId: string): Promise<void> {
  writes += 1;
  for (const listener of listeners) listener(connectionId);
  await SecureStore.setItemAsync(key, connectionId);
}

/** The merge offer hidden from Home: undefined while it is read, and null if none is, or the phone couldn't read it. */
export function useHiddenMergeOffer(): string | null | undefined {
  const [connectionId, setConnectionId] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    listeners.add(setConnectionId);
    const writesBefore = writes;
    SecureStore.getItemAsync(key)
      .then((stored) => {
        // A read that began before a write would bring back the offer it replaced.
        if (writes === writesBefore) setConnectionId(stored);
      })
      .catch(() => {
        if (writes === writesBefore) setConnectionId(null);
      });
    return () => {
      listeners.delete(setConnectionId);
    };
  }, []);
  return connectionId;
}
