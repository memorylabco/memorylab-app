import { syncContent } from '@memorylab/storage';
import { addNetworkStateListener, getNetworkStateAsync, type NetworkState } from 'expo-network';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { useAuth } from '@/auth/AuthProvider';
import { connectivityOf } from '@/capture/useConnectivity';
import { appDatabase } from '@/storage/appDatabase';
import { finishFirstSync } from '@/sync/firstSync';
import { initialSyncState, setSyncState } from '@/sync/syncState';
import { contentChanged, onLocalWrite, useUserId } from '@/storage/useContent';

const pollMs = 60_000;
const failingAfterMs = 60_000;

const connectionOf = (state: NetworkState) => `${connectivityOf(state)} ${state.type}`;

// Each halt also ends the sync under way for good, so a resume starts again from what storage holds.
type Runner = { halted: boolean; halts: number; running?: Promise<void>; sync?(): void };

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

/** Syncs now, rather than at the next minute. */
export function syncNow() {
  active?.sync?.();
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

    let failingSince: number | undefined;
    // Nothing before this counts: the phone was asleep, or on another network.
    let countsFrom = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let connection: string | undefined;
    const startCounting = () => {
      countsFrom = Date.now();
      failingSince = undefined;
      clearTimeout(retry);
    };
    const failed = async (gotNowhereSince: number, halted: () => boolean) => {
      const network = await getNetworkStateAsync().catch(() => undefined);
      if (halted()) return;
      if (network) {
        connection ??= connectionOf(network);
        if (connectivityOf(network) === 'offline') return;
      }
      failingSince ??= Math.max(gotNowhereSince, countsFrom);
      const left = failingSince + failingAfterMs - Date.now();
      clearTimeout(retry);
      if (left <= 0) setSyncState({ failing: true });
      // The next poll can miss the moment by most of a minute.
      else retry = setTimeout(sync, left);
    };

    let again = false;
    const run = async () => {
      do {
        again = false;
        const halts = runner.halts;
        const halted = () => stopped() || runner.halts !== halts;
        // A request can wait a minute for an answer before it fails.
        let gotNowhereSince = Date.now();
        try {
          await syncContent(appDatabase(), userId, (path, init) => request.current(path, init), {
            stopped: halted,
            stored: () => {
              gotNowhereSince = Date.now();
              contentChanged();
            },
          });
          if (halted()) continue;
          failingSince = undefined;
          clearTimeout(retry);
          setSyncState({ failing: false, caughtUp: true });
          if (finishFirstSync(appDatabase(), userId)) contentChanged();
        } catch {
          // A failed sync leaves its changes pending for the next one.
          if (!halted()) await failed(gotNowhereSince, halted);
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

    runner.sync = sync;
    sync();
    const stopWatchingWrites = onLocalWrite(sync);
    // The phone may have been offline since before this listener was added.
    const network = addNetworkStateListener((state) => {
      // Android also reports a network that is as it was, as when its signal changes.
      if (connectionOf(state) !== connection) {
        connection = connectionOf(state);
        startCounting();
        setSyncState({ failing: false });
      }
      if (state.isConnected && state.isInternetReachable !== false) sync();
    });
    const poll = setInterval(sync, pollMs);
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') startCounting();
    });

    return () => {
      unmounted = true;
      if (active === runner) active = undefined;
      stopWatchingWrites();
      network.remove();
      appState.remove();
      clearTimeout(retry);
      setSyncState(initialSyncState);
      clearInterval(poll);
    };
  }, [userId]);
}

export function ContentSync() {
  useContentSync();
  return null;
}
