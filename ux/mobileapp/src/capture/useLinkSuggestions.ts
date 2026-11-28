import { useAuth } from '@/auth/AuthProvider';
import { appDatabase } from '@/storage/appDatabase';
import { useUserId } from '@/storage/useContent';

import { suggestLinks, type Complete, type LinkedNote } from './linkSuggestions';
import { useAskOnPause } from './useAskOnPause';

/** Suggests links to the user's notes once typing pauses, while capture may use the AI. */
export function useLinkSuggestions(allowed: boolean, title: string, content: string): LinkedNote[] {
  const auth = useAuth();
  const userId = useUserId();
  const suggestions = useAskOnPause(allowed, title, content, (note, signal) => {
    const complete: Complete = async (preset, prompt) => {
      // The signal reaches fetch, so a note is not sent if capture stops wanting links while the sign-in refreshes.
      const response = await auth.authorizedFetch('/ai/completion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'user', content: prompt }], preset }),
        signal,
      });
      if (!response.ok) throw new Error(`Completion failed with ${response.status}`);
      return ((await response.json()) as { text?: string }).text ?? '';
    };
    return suggestLinks(appDatabase(), userId, note, complete);
  });
  return suggestions ?? [];
}
