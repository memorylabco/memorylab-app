import { onboardingCompleted } from '@memorylab/storage';
import { useState, useSyncExternalStore } from 'react';

import { appDatabase } from '@/storage/appDatabase';
import { onContentChanged } from '@/storage/useContent';

/**
 * Whether the account has completed onboarding. Once true it stays true until the account signs out, so a sync that
 * drops the flag doesn't take someone out of the app into onboarding.
 */
export function useOnboardingCompleted(userId: string | undefined): boolean {
  const completed = useSyncExternalStore(onContentChanged, () => userId !== undefined && onboardingCompleted(appDatabase(), userId));
  const [seenFor, setSeenFor] = useState<string>();
  const seen = completed ? userId : userId === undefined ? undefined : seenFor;
  if (seen !== seenFor) setSeenFor(seen);
  return userId !== undefined && seen === userId;
}
