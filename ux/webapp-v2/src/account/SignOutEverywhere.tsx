import { useEffect, useRef } from 'react';

import { useAuth } from '../auth/AuthProvider';
import { useStorage } from '../storage/StorageProvider';
import { clearLeaving, clearLeftBehind, leftOwnerOf } from './account';
import { markBack } from './left';

/**
 * Signs this tab out once any tab has removed the signed-in account's copy, as signing out there does, and clears what
 * the accounts that left this browser still have in it.
 */
export function SignOutEverywhere() {
  const { status, user, services } = useAuth();
  const storage = useStorage();
  const userId = user?.id;
  const current = useRef(userId);
  current.current = userId;

  useEffect(() => {
    // An account can sign in again in another tab, and write there, before this one hears that it left.
    const stopRemoved = storage.onRemoved(async (removed) => {
      const { isBack } = await clearLeaving(storage, removed);
      if (isBack) markBack(removed);
      else if (removed === current.current) services.firebase.signOut().catch(() => undefined);
    });

    // Safari shows one tab's writes to another late, so some can appear here after they were cleared.
    const onStorage = async ({ key, newValue }: StorageEvent) => {
      const owner = key !== null && newValue !== null ? leftOwnerOf(key) : undefined;
      if (!owner) return;
      const gone = await clearLeftBehind(storage);
      if (gone && !gone.includes(owner)) markBack(owner);
    };
    window.addEventListener('storage', onStorage);
    return () => {
      stopRemoved();
      window.removeEventListener('storage', onStorage);
    };
  }, [storage, services.firebase]);

  useEffect(() => {
    if (status === 'restoring') return;
    void clearLeftBehind(storage).then(() => {
      if (userId && userId === current.current) markBack(userId);
    });
  }, [storage, status, userId]);

  return null;
}
