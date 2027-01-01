import { useEffect } from 'react';

import { useAuth } from '../auth/AuthProvider';
import { forgetKept } from './kept';
import { keepsForOffline } from './setting';

/** Has the service worker keep v2 for opening offline once someone signs in, or removes it where it is switched off. */
export function KeepForOffline() {
  const { status } = useAuth();
  const signedIn = status === 'signedIn';

  useEffect(() => {
    if (!keepsForOffline) void removeServiceWorker().catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!keepsForOffline || !signedIn) return;
    const keep = async () => navigator.serviceWorker?.register('/sw.js');
    keep().catch(() => undefined);
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      // Registered again, as the first time may have failed.
      keep()
        .then((registration) => registration?.update())
        .catch(() => undefined);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [signedIn]);

  return null;
}

async function removeServiceWorker() {
  const registrations = (await navigator.serviceWorker?.getRegistrations()) ?? [];
  await Promise.all(registrations.map((registration) => registration.unregister()));
  await forgetKept();
}
