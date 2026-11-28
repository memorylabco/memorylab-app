import type { CallArgs, CallResult, ReadName, WriteName } from './calls';
import type { Call, SyncSettings, TestAction, ToPage, ToWorker } from './protocol';

export type StorageState = {
  /**
   * Whether this tab's worker holds the database, rather than sending its calls to the tab that does. It turns false
   * only once the worker hears that another tab took the database, which can be after that tab reports it holds it.
   */
  holder: boolean;
  /** False where the browser keeps no lasting storage, so the database can't open. Undefined until known. */
  lasting: boolean | undefined;
  /** Whether the browser agreed to keep this site's storage when space runs low. Undefined until it answers. */
  persisted: boolean | undefined;
};

/** The signed-in user, as Firebase gives it: sync asks it for an ID token before every request. */
export type Account = { id: string; idToken(forceRefresh?: boolean): Promise<string> };

export type Storage = {
  read<N extends ReadName>(name: N, ...args: CallArgs<N>): Promise<CallResult<N>>;
  write<N extends WriteName>(name: N, ...args: CallArgs<N>): Promise<CallResult<N>>;
  /** Calls the listener after every write, in any tab. */
  onChange(listener: () => void): () => void;
  state(): StorageState;
  onState(listener: () => void): () => void;
  /** Syncs the account's content with the content API from whichever tab holds the database, or stops given null. */
  setAccount(account: Account | null): void;
  /** For the storage harness only. */
  test(action: TestAction): Promise<unknown>;
};

type Waiting = { resolve: (value: never) => void; reject: (reason: Error) => void };

/** Starts this tab's storage worker, which opens the database on the origin private file system or reaches the tab that has. */
export function startStorage({ name = 'memorylab', sync }: { name?: string; sync?: SyncSettings } = {}): Storage {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'storage' });
  const send = (message: ToWorker) => worker.postMessage(message);
  const waiting = new Map<string, Waiting>();
  const changeListeners = new Set<() => void>();
  const stateListeners = new Set<() => void>();
  let state: StorageState = { holder: false, lasting: undefined, persisted: undefined };
  let account: Account | null = null;

  const setState = (changes: Partial<StorageState>) => {
    state = { ...state, ...changes };
    for (const listener of stateListeners) listener();
  };

  worker.onmessage = ({ data }: MessageEvent<ToPage>) => {
    switch (data.kind) {
      case 'reply': {
        const call = waiting.get(data.id);
        waiting.delete(data.id);
        if (data.ok) call?.resolve(data.result as never);
        else call?.reject(new Error(data.error));
        return;
      }
      case 'changed':
        for (const listener of changeListeners) listener();
        return;
      case 'state':
        setState({ holder: data.holder, ...(data.lasting === undefined ? {} : { lasting: data.lasting }) });
        return;
      case 'token': {
        const { id, refresh } = data;
        if (!account) return send({ kind: 'token', id, error: 'Not signed in' });
        account.idToken(refresh).then(
          (token) => send({ kind: 'token', id, token }),
          (err: unknown) => send({ kind: 'token', id, error: err instanceof Error ? err.message : String(err) }),
        );
        return;
      }
      case 'test':
        waiting.get(data.id)?.resolve(data.result as never);
        waiting.delete(data.id);
        return;
    }
  };

  const visible = () => document.visibilityState === 'visible';
  send({ kind: 'start', name, visible: visible(), sync });
  document.addEventListener('visibilitychange', () => send({ kind: 'visibility', visible: visible() }));
  window.addEventListener('online', () => send({ kind: 'sync' }));

  navigator.storage?.persist?.().then(
    (persisted) => setState({ persisted }),
    () => setState({ persisted: false }),
  );

  const call = (name: string, args: unknown[]) => {
    const message: Call = { id: crypto.randomUUID(), name, args, sentAt: Date.now() };
    return new Promise<never>((resolve, reject) => {
      waiting.set(message.id, { resolve, reject });
      send({ kind: 'call', call: message });
    });
  };

  const listen = (listeners: Set<() => void>) => (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return {
    read: (name, ...args) => call(name, args),
    write: (name, ...args) => call(name, args),
    onChange: listen(changeListeners),
    state: () => state,
    onState: listen(stateListeners),
    setAccount(next) {
      account = next;
      send({ kind: 'account', userId: next?.id ?? null });
    },
    test: (action) => {
      const id = crypto.randomUUID();
      return new Promise((resolve, reject) => {
        waiting.set(id, { resolve, reject });
        send({ kind: 'test', id, action });
      });
    },
  };
}
