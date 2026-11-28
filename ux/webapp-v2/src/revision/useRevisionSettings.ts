import { useEffect, useState } from 'react';

import { useStorage } from '../storage/StorageProvider';
import { revisionSettings, type RevisionSettings } from './revision';

/** The revision settings, undefined until read: an account with no settings document reads as the defaults. */
export function useRevisionSettings(userId: string): { settings?: RevisionSettings; error?: Error } {
  const storage = useStorage();
  const [result, setResult] = useState<{ settings?: RevisionSettings; error?: Error }>({});

  useEffect(() => {
    let stopped = false;
    const read = () =>
      storage.read('settings', userId).then(
        (doc) => !stopped && setResult({ settings: revisionSettings(doc) }),
        (error: Error) => !stopped && setResult((previous) => ({ ...previous, error })),
      );
    read();
    const unsubscribe = storage.onChange(read);
    return () => {
      stopped = true;
      unsubscribe();
    };
  }, [storage, userId]);

  return result;
}
