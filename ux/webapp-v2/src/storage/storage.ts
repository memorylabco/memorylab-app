import { accountOf } from './accountOf';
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
  /** Whether a later release has changed the database, so this tab can't open it. */
  outOfDate: boolean;
  /** Whether the storage worker's or the database's own code couldn't be fetched, so nothing can be read. */
  unfetched: boolean;
  /** Whether any call has been answered, so the screens have something to show. */
  answered: boolean;
  /** False once a write that a reload would lose couldn't be kept for the page after it. */
  unsentKept: boolean;
  /** Whether storage refused a write the page before this one couldn't save, which is kept to try again. */
  replayRefused: boolean;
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
  /**
   * Syncs the account's content with the content API from whichever tab holds the database, or stops given null.
   * Signing an account in lets one halted before `since`, when it signed in, sync and write again.
   */
  setAccount(account: Account | null, since?: number): void;
  /** Asks the tab holding the database to sync now. */
  sync(): void;
  /**
   * Stops syncing an account and refuses its writes, in every tab, while the server deletes it. It settles once a sync
   * request already sent for it has finished, with the function that lifts this halt. Signing the account in lifts it
   * only once this page has closed.
   */
  haltAccount(userId: string): Promise<() => Promise<void>>;
  /**
   * Deletes this browser's copy of an account and halts it, once a sync request already sent for it has finished.
   * With `ifSent`, it deletes nothing while an edit hasn't reached the server, and returns false.
   */
  removeAccount(userId: string, options?: { ifSent?: boolean }): Promise<boolean>;
  /** Keeps every write not yet answered for the page a reload is about to open. */
  keepForReload(): void;
  /** Calls the listener with each account whose copy any tab removed. */
  onRemoved(listener: (userId: string) => void): () => void;
  /** For the storage harness only. */
  test(action: TestAction): Promise<unknown>;
};

type Waiting = { resolve: (value: never) => void; reject: (reason: Error) => void };

/** The writes the page before this one in the tab kept, as none had answered them. */
function unsentBefore(key: string): Call[] {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? '[]') as Call[];
  } catch {
    return [];
  }
}

/** Starts this tab's storage worker, which opens the database on the origin private file system or reaches the tab that has. */
export function startStorage({ name = 'memorylab', sync }: { name?: string; sync?: SyncSettings } = {}): Storage {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'storage' });
  const send = (message: ToWorker) => worker.postMessage(message);
  const waiting = new Map<string, Waiting>();
  const changeListeners = new Set<() => void>();
  const stateListeners = new Set<() => void>();
  const removedListeners = new Set<(userId: string) => void>();
  // Held by a page for each deletion it has under way, so a sign-in elsewhere can tell one left by a closed page.
  const deletionLocks = (userId: string) => `${name}-deleting/${encodeURIComponent(userId)}/`;
  let state: StorageState = { holder: false, lasting: undefined, persisted: undefined, outOfDate: false, unfetched: false, answered: false, unsentKept: true, replayRefused: false };
  let account: Account | null = null;

  const setState = (changes: Partial<StorageState>) => {
    state = { ...state, ...changes };
    for (const listener of stateListeners) listener();
  };

  // An out-of-date tab's writes can go unanswered, so they are kept for the page its reload opens, which sends them again.
  const unsentKey = `${name}-unsent-writes`;
  const unsent = new Map<string, Call>();
  let carriesUnsent = false;
  let leaving = false;
  const refused = new Set<string>();
  const keepUnsent = () => {
    if (!state.outOfDate && !leaving && !carriesUnsent) return;
    let kept = true;
    try {
      if (unsent.size > 0) sessionStorage.setItem(unsentKey, JSON.stringify([...unsent.values()]));
      else sessionStorage.removeItem(unsentKey);
    } catch {
      kept = unsent.size === 0;
    }
    if (kept !== state.unsentKept) setState({ unsentKept: kept });
  };
  const showRefused = () => {
    const replayRefused = account !== null && refused.size > 0;
    if (replayRefused !== state.replayRefused) setState({ replayRefused });
  };
  /** Forgets the unanswered writes of every account but those `keep` names, as signing out leaves nothing of one here. */
  const forgetUnsent = (keep: (userId: string | undefined) => boolean) => {
    for (const [id, write] of unsent) {
      if (keep(accountOf(write.args))) continue;
      unsent.delete(id);
      refused.delete(id);
    }
    keepUnsent();
    showRefused();
  };

  let heard = false;
  // Before the worker has said anything, its script couldn't be fetched.
  worker.onerror = () => !heard && setState({ unfetched: true });
  worker.onmessage = ({ data }: MessageEvent<ToPage>) => {
    heard = true;
    switch (data.kind) {
      case 'databaseCode':
        if (state.unfetched === data.fetched) setState({ unfetched: !data.fetched });
        return;
      case 'reply': {
        const call = waiting.get(data.id);
        waiting.delete(data.id);
        const write = unsent.get(data.id);
        if (write && !data.ok && write.kept) {
          refused.add(data.id);
          showRefused();
        } else if (write) {
          unsent.delete(data.id);
          keepUnsent();
        }
        // Another tab can answer though this one's worker lacks the database's code.
        if (data.ok && (!state.answered || state.unfetched)) setState({ answered: true, unfetched: false });
        if (data.ok) call?.resolve(data.result as never);
        else call?.reject(new Error(data.error));
        return;
      }
      case 'changed':
        for (const listener of changeListeners) listener();
        return;
      case 'outOfDate':
        setState({ outOfDate: true });
        keepUnsent();
        return;
      case 'removed':
        forgetUnsent((userId) => userId !== data.userId);
        for (const listener of removedListeners) listener(data.userId);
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
  window.addEventListener('beforeunload', () => send({ kind: 'leaving' }));
  window.addEventListener('offline', () => send({ kind: 'connection' }));
  window.addEventListener('online', () => {
    send({ kind: 'connection' });
    send({ kind: 'sync' });
  });

  navigator.storage?.persist?.().then(
    (persisted) => setState({ persisted }),
    () => setState({ persisted: false }),
  );

  const call = (name: string, args: unknown[], write = false) => {
    const message: Call = { id: crypto.randomUUID(), name, args, sentAt: Date.now() };
    if (write) {
      unsent.set(message.id, message);
      keepUnsent();
    }
    return new Promise<never>((resolve, reject) => {
      waiting.set(message.id, { resolve, reject });
      send({ kind: 'call', call: message });
    });
  };

  for (const before of unsentBefore(unsentKey)) {
    const message = { ...before, kept: true };
    carriesUnsent = true;
    unsent.set(message.id, message);
    send({ kind: 'call', call: message });
  }

  const listen = <L>(listeners: Set<L>) => (listener: L) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return {
    read: (name, ...args) => call(name, args),
    write: (name, ...args) => call(name, args, true),
    onChange: listen(changeListeners),
    state: () => state,
    onState: listen(stateListeners),
    setAccount(next, since = Date.now()) {
      account = next;
      forgetUnsent((userId) => userId === next?.id);
      if (next) {
        const prefix = deletionLocks(next.id);
        navigator.locks
          .query()
          .then(({ held = [] }) => held.flatMap(({ name }) => (name?.startsWith(prefix) ? [name.slice(prefix.length)] : [])))
          .then((live) => call('signInAccount', [next.id, since, live]))
          .catch(() => undefined);
      }
      send({ kind: 'account', userId: next?.id ?? null });
    },
    sync: () => send({ kind: 'sync' }),
    async haltAccount(userId) {
      const deletion = crypto.randomUUID();
      let unlock!: () => void;
      await new Promise<void>((granted) => {
        void navigator.locks.request(`${deletionLocks(userId)}${deletion}`, () => {
          granted();
          return new Promise<void>((resolve) => (unlock = resolve));
        });
      });
      try {
        await call('haltAccount', [userId, deletion]);
      } catch (error) {
        unlock();
        throw error;
      }
      return async () => {
        try {
          await call('resumeAccount', [userId, deletion]);
        } finally {
          unlock();
        }
      };
    },
    removeAccount: (userId, options = {}) => call('removeAccount', [userId, options]),
    keepForReload() {
      leaving = true;
      keepUnsent();
    },
    onRemoved: listen(removedListeners),
    test: (action) => {
      const id = crypto.randomUUID();
      return new Promise((resolve, reject) => {
        waiting.set(id, { resolve, reject });
        send({ kind: 'test', id, action });
      });
    },
  };
}
