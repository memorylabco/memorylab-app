import { useSyncExternalStore } from 'react';

export type SyncState = {
  /** Syncs have failed online for long enough to say so. */
  failing: boolean;
  /** A sync has caught up with the server since the app opened. */
  caughtUp: boolean;
};

export const initialSyncState: SyncState = { failing: false, caughtUp: false };

let state = initialSyncState;
const listeners = new Set<() => void>();

export function setSyncState(changes: Partial<SyncState>) {
  const next = { ...state, ...changes };
  if (next.failing === state.failing && next.caughtUp === state.caughtUp) return;
  state = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const useSyncState = () => useSyncExternalStore(subscribe, () => state);
