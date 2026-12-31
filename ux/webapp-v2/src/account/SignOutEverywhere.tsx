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

  useEffect(
    // Firebase can sign this tab out before it hears that the account's copy was removed.
    () =>
      storage.onRemoved((removed) => {
        clearKeptOutsideStorage(removed);
        if (removed === current.current) services.firebase.signOut().catch(() => undefined);
      }),
    [storage, services.firebase],
  );

  useEffect(() => {
    // Safari shows one tab's writes to another late, so some can appear here after they were cleared.
    const onStorage = ({ newValue }: StorageEvent) => {
      if (newValue !== null) for (const each of accountsLeft()) clearKeptOutsideStorage(each);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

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
