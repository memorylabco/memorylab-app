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
  const { user, services } = useAuth();
  const storage = useStorage();
  const userId = user?.id;
  const current = useRef(userId);
  current.current = userId;

  const asked = useRef<Promise<unknown>>(undefined);
  useEffect(() => {
    asked.current = clearLeftBehind(storage, userId).then(() => {
      if (userId && userId === current.current) markBack(userId);
    });
  }, [storage, userId]);

  useEffect(() => {
    // An account can sign in again in another tab, and write there, before this one hears that it left.
    const stopRemoved = storage.onRemoved(async (removed) => {
      const { isBack } = await clearLeaving(storage, removed);
      if (isBack) markBack(removed);
      else if (removed === current.current) services.firebase.signOut().catch(() => undefined);
    });

    // Safari shows one tab's writes to another late, so some can appear here after they were cleared.
    const onStorage = async ({ key, newValue }: StorageEvent) => {
      if (key === null || newValue === null) return;
      // Until storage first answers, this page doesn't know who left before it opened.
      await asked.current;
      const owner = leftOwnerOf(key);
      if (!owner) return;
      const gone = await clearLeftBehind(storage, current.current);
      if (gone && !gone.includes(owner)) markBack(owner);
    };
    window.addEventListener('storage', onStorage);
    return () => {
      stopRemoved();
      window.removeEventListener('storage', onStorage);
    };
  }, [storage, services.firebase]);

  return null;
}
