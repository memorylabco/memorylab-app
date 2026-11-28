import { useAuth } from '../auth/AuthProvider';
import { contentApiUrl as defaultContentApiUrl } from '../auth/config';
import { useQuery, useStorage } from '../storage/StorageProvider';
import * as account from './account';

/**
 * The signed-in user, how many of their edits haven't reached the server, and the ways to sign out. The sign-out
 * warning offers `sendThenSignOut` and `signOut` while `unsent` is above 0.
 */
export function useAccount(contentApiUrl = defaultContentApiUrl) {
  const { user, services } = useAuth();
  const storage = useStorage();
  const status = useQuery('syncStatus', user?.id ?? '');
  const session = (): account.Session => {
    if (!user) throw new Error('Not signed in');
    return { storage, user, firebase: services.firebase, contentApiUrl };
  };
  return {
    user,
    unsent: user ? status.data?.unsent : undefined,
    signOut: () => account.signOut(session()),
    sendThenSignOut: (signal?: AbortSignal) => account.sendThenSignOut(session(), signal),
    deleteAccount: () => account.deleteAccount(session()),
  };
}
