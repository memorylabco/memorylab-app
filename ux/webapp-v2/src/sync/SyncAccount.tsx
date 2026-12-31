import { useEffect } from 'react';

import { clearLeftBehind } from '../account/account';
import { useAuth } from '../auth/AuthProvider';
import { useStorage } from '../storage/StorageProvider';

/** Gives storage the signed-in user, whose content it syncs with ID tokens from Firebase. */
export function SyncAccount() {
  const { user } = useAuth();
  const storage = useStorage();

  useEffect(() => {
    if (!user) return storage.setAccount(null);
    let current = true;
    void clearLeftBehind(storage).then(() => {
      if (current) storage.setAccount(user);
    });
    return () => {
      current = false;
    };
  }, [storage, user]);

  return null;
}
