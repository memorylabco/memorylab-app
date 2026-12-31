import { useEffect } from 'react';

import { useAuth } from '../auth/AuthProvider';
import { useStorage } from '../storage/StorageProvider';

/** Gives storage the signed-in user, whose content it syncs with ID tokens from Firebase. */
export function SyncAccount() {
  const { status, user } = useAuth();
  const storage = useStorage();

  useEffect(() => {
    if (status !== 'restoring') storage.setAccount(user);
  }, [storage, status, user]);

  return null;
}
