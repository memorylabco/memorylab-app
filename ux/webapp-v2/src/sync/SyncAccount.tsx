import { useEffect } from 'react';

import { clearLeftBehind } from '../account/account';
import { useAuth } from '../auth/AuthProvider';
import { useStorage } from '../storage/StorageProvider';

/** Gives storage the signed-in user, whose content it syncs with ID tokens from Firebase. */
export function SyncAccount() {
  const { status, user } = useAuth();
  const storage = useStorage();

  useEffect(() => {
    if (status === 'restoring') return;
    if (!user) return storage.setAccount(null);
    let current = true;
    // The answer can take until after a later sign-out, which this sign-in mustn't undo.
    const since = Date.now();
    void clearLeftBehind(storage, user.id).then(() => {
      if (current) storage.setAccount(user, since);
    });
    return () => {
      current = false;
    };
  }, [storage, status, user]);

  return null;
}
