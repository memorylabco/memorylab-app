import { createRoot } from 'react-dom/client';

import { startStorage, type Storage } from '../storage';
import { StorageProvider, useQuery, useStorageState } from '../StorageProvider';

// The browser tests drive this page: each test names its own database, so tests never share one.
const name = new URLSearchParams(location.search).get('db') ?? 'harness';
const storage = startStorage({ name });

type Fired = { settled: boolean; ok?: boolean; result?: unknown; error?: string };
const fired: Record<string, Fired> = {};

function Notes({ userId }: { userId: string }) {
  const notes = useQuery('allNotes', userId);
  const { lasting } = useStorageState();
  return (
    <>
      <p data-testid="notes">{notes.data === undefined ? 'loading' : notes.data.length}</p>
      <p data-testid="lasting">{String(lasting)}</p>
    </>
  );
}

const userId = new URLSearchParams(location.search).get('user') ?? 'alice';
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
};

Object.assign(window, { harness });
