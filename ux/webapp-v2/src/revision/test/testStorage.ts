import { nodeStorage } from '../../agent/test/nodeStorage';
import type { Storage } from '../../storage/storage';

/**
 * The storage worker's calls run on better-sqlite3 in this thread. `hold()` makes every write wait, still to run
 * for real, until the test releases it. `refuse()` fails every call, as the worker does where the browser keeps no
 * lasting storage.
 */
export function testStorage() {
  const { db, storage: calls } = nodeStorage();
  const listeners = new Set<() => void>();
  let held: Promise<void> | undefined;
  let refusal: string | undefined;
  const refused = () => (refusal ? Promise.reject(new Error(refusal)) : undefined);

  const storage: Storage = {
    read: (name, ...args) => refused() ?? calls.read(name, ...args),
    async write(name, ...args) {
      await held;
      await refused();
      const result = await calls.write(name, ...args);
      for (const listener of listeners) listener();
      return result;
    },
    onChange(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    state: () => ({ holder: true, lasting: true, persisted: true }),
    onState: () => () => {},
    setAccount() {},
    test: async () => undefined,
  };

  function hold() {
    let release!: () => void;
    held = new Promise((resolve) => {
      release = () => {
        held = undefined;
        resolve();
      };
    });
    return release;
  }

  const refuse = (message: string) => {
    refusal = message;
  };

  return { db, storage, hold, refuse };
}
