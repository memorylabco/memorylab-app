import { useState, useSyncExternalStore } from 'react';

import { appDatabase } from '@/storage/appDatabase';
import { onContentChanged } from '@/storage/useContent';

import { firstSyncFinished } from './firstSync';

/**
 * Whether the account's first sync on this phone has finished. It stays true until the account signs out, as signing
 * out forgets the first sync just before the account is gone.
 */
export function useFirstSyncFinished(userId: string | undefined): boolean {
  const finished = useSyncExternalStore(onContentChanged, () => userId !== undefined && firstSyncFinished(appDatabase(), userId));
  const [openedFor, setOpenedFor] = useState<string>();
  const opened = finished ? userId : userId === undefined ? undefined : openedFor;
  if (opened !== openedFor) setOpenedFor(opened);
  return userId !== undefined && opened === userId;
}
