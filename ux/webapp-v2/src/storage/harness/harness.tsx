import { createRoot } from 'react-dom/client';

import { startStorage, type Storage } from '../storage';
import { StorageProvider, useQuery, useStorageState } from '../StorageProvider';

// The browser tests drive this page: each test names its own database, so tests never share one.
const params = new URLSearchParams(location.search);
const name = params.get('db') ?? 'harness';
const userId = params.get('user') ?? 'alice';
const contentApiUrl = params.get('api');
const storage = startStorage({
  name,
  ...(contentApiUrl
    ? {
        sync: {
          contentApiUrl,
          everyMs: Number(params.get('syncEveryMs')) || undefined,
          lastRequestWaitMs: Number(params.get('lastRequestWaitMs')) || undefined,
          requestWaitMs: Number(params.get('requestWaitMs')) || undefined,
        },
      }
    : {}),
});

// Stands in for Firebase, which keeps an ID token until it expires and gets a new one when made to refresh.
let tokens = { cached: params.get('token') ?? '', refreshed: params.get('token') ?? '' };
if (contentApiUrl) {
  storage.setAccount({
    id: userId,
    async idToken(refresh) {
      if (refresh) tokens.cached = tokens.refreshed;
      return tokens.cached;
    },
  });
}

type Fired = { settled: boolean; ok?: boolean; result?: unknown; error?: string };
const fired: Record<string, Fired> = {};

function Notes({ userId }: { userId: string }) {
  const notes = useQuery('allNotes', userId);
  const status = useQuery('syncStatus', userId);
  const { lasting } = useStorageState();
  return (
    <>
      <p data-testid="notes">{notes.data === undefined ? 'loading' : notes.data.length}</p>
      <p data-testid="lasting">{String(lasting)}</p>
      <p data-testid="received">{status.data?.received ?? 'loading'}</p>
      <p data-testid="finished">{status.data === undefined ? 'loading' : String(status.data.finished)}</p>
      <p data-testid="unsent">{status.data?.unsent ?? 'loading'}</p>
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StorageProvider storage={storage}>
    <Notes userId={userId} />
  </StorageProvider>,
);

export type Harness = {
  storage: Storage;
  /** Starts a call and returns at once, so a test can close a tab before it is answered. */
  fire(key: string, name: string, ...args: unknown[]): void;
  fired(key: string): Fired | undefined;
  setToken(cached: string, refreshed: string): void;
  changes: number;
};

const harness: Harness = {
  storage,
  fire(key, name, ...args) {
    fired[key] = { settled: false };
    (storage.write as (name: string, ...args: unknown[]) => Promise<unknown>)(name, ...args).then(
      (result) => (fired[key] = { settled: true, ok: true, result }),
      (err: Error) => (fired[key] = { settled: true, ok: false, error: err.message }),
    );
  },
  fired: (key) => fired[key],
  setToken(cached, refreshed) {
    tokens = { cached, refreshed };
  },
  changes: 0,
};
storage.onChange(() => harness.changes++);

Object.assign(window, { harness });
