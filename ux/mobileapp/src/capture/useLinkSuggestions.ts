import { useAuth } from '@/auth/AuthProvider';
import { appDatabase } from '@/storage/appDatabase';
import { useUserId } from '@/storage/useContent';

import { suggestLinks, type LinkedNote } from './linkSuggestions';
import { useAskOnPause } from './useAskOnPause';

/** Suggests links to the user's notes once typing pauses, while capture may use the network. */
export function useLinkSuggestions(allowed: boolean, title: string, content: string): LinkedNote[] {
  const auth = useAuth();
  const userId = useUserId();
  // The signal reaches fetch, so a note is not sent if capture stops wanting links while the sign-in refreshes.
  const { answer: suggestions } = useAskOnPause(allowed, title, content, (note, signal) =>
    suggestLinks(appDatabase(), userId, note, auth.authorizedFetch, signal),
  );
  return suggestions ?? [];
}
