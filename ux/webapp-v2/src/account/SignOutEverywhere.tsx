import { useEffect } from 'react';

import { useAuth } from '../auth/AuthProvider';
import { useStorage } from '../storage/StorageProvider';
import { clearKeptOutsideStorage } from './account';

/** Signs this tab out once any tab has removed the signed-in account's copy, as signing out there does. */
export function SignOutEverywhere() {
  const { user, services } = useAuth();
  const storage = useStorage();
  const userId = user?.id;

  useEffect(() => {
    if (!userId) return;
    return storage.onRemoved((removed) => {
      if (removed !== userId) return;
      clearKeptOutsideStorage(userId);
      services.firebase.signOut().catch(() => undefined);
    });
  }, [storage, userId, services.firebase]);

  return null;
}
