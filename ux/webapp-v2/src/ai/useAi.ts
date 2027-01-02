import { useAuth } from '../auth/AuthProvider';
import { authorisedFetch, type AuthorisedFetch } from '../auth/authorisedFetch';
import { contentApiUrl } from '../auth/config';
import { useOnline } from '../frame/frameData';
import { useQuery } from '../storage/StorageProvider';
import type { Storage } from '../storage/storage';

/** Whether AI can be reached, or 'off' when the person said no to it. */
export function useAi(): 'on' | 'offline' | 'off' {
  const { user } = useAuth();
  const online = useOnline();
  const { data: allowed } = useQuery('mayUseAi', user?.id ?? '');
  return allowed === false ? 'off' : online ? 'on' : 'offline';
}

/** Sends the user's requests that AI reads, and refuses to once they said no to it. Every such request goes through this. */
export const aiFetch = (
  storage: Pick<Storage, 'read'>,
  user: { id: string; idToken(forceRefresh?: boolean): Promise<string> },
): AuthorisedFetch => authorisedFetch(contentApiUrl, user.idToken, () => storage.read('mayUseAi', user.id));
