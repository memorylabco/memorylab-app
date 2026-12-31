import { syncContent } from '@memorylab/storage';
import { addNetworkStateListener } from 'expo-network';
import { useEffect, useRef } from 'react';

import { useAuth } from '@/auth/AuthProvider';
import { appDatabase } from '@/storage/appDatabase';
import { finishFirstSync } from '@/sync/firstSync';
import { contentChanged, onLocalWrite, useUserId } from '@/storage/useContent';

const pollMs = 60_000;

// Each halt also ends the sync under way for good, so a resume starts again from what storage holds.
type Runner = { halted: boolean; halts: number; running?: Promise<void> };

let active: Runner | undefined;

/**
 * Stops syncing until resumed, and settles once a request already sent has finished,
 * so neither a sign-out's removal of the user's notes nor an account deletion is undone.
 */
export async function haltSync() {
  if (!active) return;
  active.halted = true;
  active.halts += 1;
  await active.running;
}

export function resumeSync() {
  if (active) active.halted = false;
}

/** Syncs on launch, on reconnect, after every local write and once a minute, in the background. */
export function useContentSync() {
  const { authorizedFetch } = useAuth();
  const userId = useUserId();
  const request = useRef(authorizedFetch);

  useEffect(() => {
    request.current = authorizedFetch;
  });

  useEffect(() => {
    if (!userId) return;
    const runner: Runner = { halted: false, halts: 0 };
    let unmounted = false;
    active = runner;
    const stopped = () => unmounted || runner.halted;

    let again = false;
    const run = async () => {
      do {
        again = false;
        const halts = runner.halts;
        const halted = () => stopped() || runner.halts !== halts;
        try {
          await syncContent(appDatabase(), userId, (path, init) => request.current(path, init), {
            stopped: halted,
            stored: contentChanged,
          });
          if (!halted() && finishFirstSync(appDatabase(), userId)) contentChanged();
        } catch {
          // A failed sync leaves its changes pending for the next one.
        }
      } while (again && !stopped());
    };
    const sync = () => {
      if (stopped()) return;
      if (runner.running) {
        again = true;
        return;
      }
      runner.running = run().finally(() => {
        runner.running = undefined;
      });
    };

    sync();
    const stopWatchingWrites = onLocalWrite(sync);
    // The phone may have been offline since before this listener was added.
    const network = addNetworkStateListener((state) => {
      if (state.isConnected && state.isInternetReachable !== false) sync();
    });
    const poll = setInterval(sync, pollMs);

    return () => {
      unmounted = true;
      if (active === runner) active = undefined;
      stopWatchingWrites();
      network.remove();
      clearInterval(poll);
    };
  }, [userId]);
}

export function ContentSync() {
  useContentSync();
  return null;
}
