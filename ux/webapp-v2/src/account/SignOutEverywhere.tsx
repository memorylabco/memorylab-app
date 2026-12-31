import { useEffect, useRef } from 'react';

import { useAuth } from '../auth/AuthProvider';
import { useStorage } from '../storage/StorageProvider';
import { clearKeptOutsideStorage } from './account';
import { accountsLeft, markBack } from './left';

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
    if (userId) markBack(userId);
  }, [userId]);

  useEffect(() => {
    // An account can sign in again in another tab, and write there, before this one hears that it left. The app opens
    // there only once storage has it back, so storage is asked before anything is cleared.
    const signedOut = () => storage.read('signedOutAccounts');

    const stopRemoved = storage.onRemoved(async (removed) => {
      const gone = await signedOut().catch(() => [removed]);
      if (!gone.includes(removed)) return;
      clearKeptOutsideStorage(removed);
      if (removed === current.current) services.firebase.signOut().catch(() => undefined);
    });

    // Safari shows one tab's writes to another late, so some can appear here after they were cleared.
    const onStorage = async ({ key, newValue }: StorageEvent) => {
      const owner = newValue === null ? undefined : accountsLeft().find((each) => key?.split('/').includes(encodeURIComponent(each)));
      if (!owner) return;
      const gone = await signedOut().catch(() => undefined);
      if (gone?.includes(owner)) clearKeptOutsideStorage(owner);
      else if (gone) markBack(owner);
    };
    window.addEventListener('storage', onStorage);
    return () => {
      stopRemoved();
      window.removeEventListener('storage', onStorage);
    };
  }, [storage, services.firebase]);

  useEffect(() => {
    if (status === 'restoring') return;
    // The page an account signed out from can close before it sees all that other tabs wrote.
    storage.read('signedOutAccounts').then(
      (accounts) => {
        for (const each of accounts) if (each !== current.current) clearKeptOutsideStorage(each);
      },
      () => undefined,
    );
  }, [storage, status, userId]);

  return null;
}
