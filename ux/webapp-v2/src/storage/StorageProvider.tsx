import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';

import type { CallArgs, CallResult, ReadName } from './calls';
import type { Storage, StorageState } from './storage';

const StorageContext = createContext<Storage | null>(null);

export function StorageProvider({ storage, children }: { storage: Storage; children: ReactNode }) {
  return <StorageContext.Provider value={storage}>{children}</StorageContext.Provider>;
}

export function useStorage(): Storage {
  const storage = useContext(StorageContext);
  if (!storage) throw new Error('useStorage needs a StorageProvider');
  return storage;
}

/** Whether this browser keeps lasting storage, and whether it agreed to keep v2's. */
export function useStorageState(): StorageState {
  const storage = useStorage();
  return useSyncExternalStore(storage.onState, storage.state);
}

export type Query<T> = { data: T | undefined; error: Error | undefined };

/** Reads a storage function by name, and reads it again after any write in any tab. */
export function useQuery<N extends ReadName>(name: N, ...args: CallArgs<N>): Query<CallResult<N>> {
  const storage = useStorage();
  const [query, setQuery] = useState<Query<CallResult<N>>>({ data: undefined, error: undefined });
  // Callers pass a fresh array of arguments on every render.
  const key = JSON.stringify([name, args]);

  useEffect(() => {
    let latest = 0;
    let stopped = false;
    const read = () => {
      const run = ++latest;
      storage.read(name, ...args).then(
        (data) => {
          if (!stopped && run === latest) setQuery({ data, error: undefined });
        },
        (error: Error) => {
          if (!stopped && run === latest) setQuery((previous) => ({ data: previous.data, error }));
        },
      );
    };
    read();
    const unsubscribe = storage.onChange(read);
    return () => {
      stopped = true;
      unsubscribe();
    };
  }, [storage, key]);

  return query;
}
