import { aiAnswer, type Database } from '@memorylab/storage';
import { useState, useSyncExternalStore } from 'react';

import { useAuth } from '@/auth/AuthProvider';
import { useConnectivity, type Connectivity } from '@/capture/useConnectivity';
import { appDatabase } from '@/storage/appDatabase';
import { onContentChanged, useUserId } from '@/storage/useContent';

// The phone asks everyone, so an answer a sync dropped is no yes.
const saidYes = (db: Database, userId: string) => aiAnswer(db, userId) === true;

/** Whether the person has said AI may read their notes. */
export function useAiAllowed(): boolean {
  const userId = useUserId();
  return useSyncExternalStore(onContentChanged, () => saidYes(appDatabase(), userId));
}

/** Whether AI can be reached, or 'off' when the person hasn't said it may read their notes. */
export function useAiConnectivity(): Connectivity | 'off' {
  const allowed = useAiAllowed();
  const connectivity = useConnectivity();
  return allowed ? connectivity : 'off';
}

/** Sends a request that AI reads, and refuses to unless the person has said it may. Every such request goes through this. */
export function useAiFetch() {
  const { authorizedFetch } = useAuth();
  const userId = useUserId();
  return async (path: string, init?: RequestInit): Promise<Response> => {
    if (!saidYes(appDatabase(), userId)) throw new Error('AI is off');
    return authorizedFetch(path, init);
  };
}

/** Whether the account has answered. Once true it stays true until it signs out, so a sync that drops the answer doesn't take someone out of the app. */
export function useAiAnswered(userId: string | undefined): boolean {
  const answered = useSyncExternalStore(onContentChanged, () => userId !== undefined && aiAnswer(appDatabase(), userId) !== undefined);
  const [seenFor, setSeenFor] = useState<string>();
  const seen = answered ? userId : userId === undefined ? undefined : seenFor;
  if (seen !== seenFor) setSeenFor(seen);
  return userId !== undefined && seen === userId;
}
