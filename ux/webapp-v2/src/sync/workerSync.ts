import { syncContent, type Database, type Request } from '@memorylab/storage';

import { isHalted } from '../storage/accounts';
import type { SyncSettings } from '../storage/protocol';
import { clearSyncFailures, finishFirstSync, syncFailed } from './syncStatus';

// The most /sync/pull sends at once.
const pullBatchSize = 500;
const defaultEveryMs = 60_000;
const defaultLastRequestWaitMs = 10_000;
const defaultFailingAfterMs = 60_000;
const defaultRequestWaitMs = 60_000;
// A slow connection still sends this much, so a request gets longer to send more.
const slowestBytesPerMs = 10;

type Hold = { lost: boolean };

/** What the storage worker gives sync: its hold on the database, and its page's ID tokens. */
export type SyncHost = {
  hold(): Hold | undefined;
  open(held: Hold): Promise<Database | undefined>;
  /** An ID token, which nothing waits for once the signal aborts. */
  token(refresh: boolean, signal: AbortSignal): Promise<string>;
  /** Settles once the page isn't being left, as storing an answer or a failure uses the database. */
  stays(): Promise<void>;
  /** Tells every tab that sync stored something. */
  stored(): void;
  /** Keeps the database file open while a sync runs. */
  busy(syncing: boolean): void;
  whenAwake(task: () => void): void;
};

/** Syncs the account's content from the tab holding the database, one run at a time. */
export function workerSync(
  host: SyncHost,
  {
    contentApiUrl,
    everyMs = defaultEveryMs,
    lastRequestWaitMs = defaultLastRequestWaitMs,
    failingAfterMs = defaultFailingAfterMs,
    requestWaitMs = defaultRequestWaitMs,
  }: SyncSettings,
) {
  let userId: string | undefined;
  // Moves on whenever the sync under way must stop writing.
  let generation = 0;
  let running: Promise<void> | undefined;
  let again = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let inFlight: AbortController | undefined;
  // When the request under way is given up on, unless more of its answer arrives first.
  let giveUpAt = Infinity;
  let givingUp: ReturnType<typeof setTimeout> | undefined;
  // The longest the sync under way has let a request go unanswered.
  let longestWaitMs = 0;
  // When the browser last went offline or came back.
  let connectionChangedAt = 0;
  // How many sign-outs or account deletions are halting each account, until their writes record the halt or give it up.
  const halting = new Map<string, number>();

  function waitFor(ms: number) {
    clearTimeout(givingUp);
    giveUpAt = Date.now() + ms;
    longestWaitMs = Math.max(longestWaitMs, ms);
    givingUp = setTimeout(giveUp, ms);
  }

  /** Ends the sync under way as one that failed. A dead connection can leave its request unanswered for good. */
  function giveUp() {
    inFlight?.abort(new Error('No answer came'));
  }

  const request =
    (signal: AbortSignal): Request =>
    async (path, init) => {
      const send = async (refresh: boolean) => {
        waitFor(requestWaitMs);
        const headers = new Headers(init.headers);
        headers.set('X-USER-AUTH', await unlessAborted(host.token(refresh, signal), signal));
        waitFor(requestWaitMs + new TextEncoder().encode(String(init.body ?? '')).length / slowestBytesPerMs);
        // Firefox otherwise keeps each answer, and the notes in it, on disk past signing out.
        return fetch(`${contentApiUrl}${path}`, { ...init, headers, signal, cache: 'no-store' });
      };
      const response = await send(false);
      // An ID token can expire or be revoked before Firebase's clock says so.
      return heard(response.status === 401 ? await send(true) : response);
    };

  /** The answer, waited for afresh as each piece of it arrives. */
  function heard(response: Response): Response {
    waitFor(requestWaitMs);
    if (!response.body) return response;
    const pieces = new TransformStream<Uint8Array, Uint8Array>({
      transform(piece, controller) {
        waitFor(requestWaitMs);
        controller.enqueue(piece);
      },
      flush: () => host.stays(),
    });
    return new Response(response.body.pipeThrough(pieces), response);
  }

  async function once() {
    const held = host.hold();
    const user = userId;
    if (!held || !user) return;
    const started = generation;
    const stopped = () => held.lost || generation !== started;
    const db = await host.open(held);
    if (!db || stopped() || halting.has(user) || isHalted(db, user)) return;
    const controller = (inFlight = new AbortController());
    host.busy(true);
    // A request can wait minutes for an answer before it fails.
    let gotNowhereSince = Date.now();
    longestWaitMs = 0;
    const stored = () => {
      gotNowhereSince = Date.now();
      host.stored();
    };
    try {
      await syncContent(db, user, request(controller.signal), { stopped, stored, pullBatchSize });
      if (stopped()) return;
      const finished = finishFirstSync(db, user);
      if (clearSyncFailures(db, user) || finished) host.stored();
    } catch {
      await host.stays();
      // A failed sync leaves its changes pending for the next one.
      if (!stopped()) failed(db, user, gotNowhereSince);
    } finally {
      clearTimeout(givingUp);
      giveUpAt = Infinity;
      host.busy(false);
    }
  }

  function failed(db: Database, user: string, gotNowhereSince: number) {
    clearTimeout(retry);
    try {
      if (!navigator.onLine) {
        if (clearSyncFailures(db, user)) host.stored();
        return;
      }
      const { since, changed } = syncFailed(db, user, Math.max(gotNowhereSince, connectionChangedAt), longestWaitMs, failingAfterMs);
      if (changed) host.stored();
      const left = since + failingAfterMs - Date.now();
      // The timer's own syncs can miss the moment by most of a minute.
      if (left > 0) retry = setTimeout(() => host.whenAwake(sync), left);
    } catch {
      // A disk that is full or failing can refuse this record too.
    }
  }

  function sync() {
    if (!host.hold() || !userId || halting.has(userId)) return;
    if (running) {
      again = true;
      // Timers stop while the computer sleeps, and the clock doesn't.
      if (Date.now() > giveUpAt) giveUp();
      return;
    }
    running = (async () => {
      try {
        do {
          again = false;
          await once();
        } while (again);
      } finally {
        // Cleared in the same step as the last look at `again`, or a sync asked for in between would be dropped.
        running = undefined;
      }
    })();
  }

  /**
   * Gives up on a request from before the browser went offline or came back, and forgets the failures before it, which
   * say nothing of the server.
   */
  async function connectionChanged() {
    connectionChangedAt = Date.now();
    giveUp();
    clearTimeout(retry);
    const held = host.hold();
    const user = userId;
    if (!held || !user) return;
    const db = await host.open(held).catch(() => undefined);
    if (!db || held.lost) return;
    try {
      if (clearSyncFailures(db, user)) host.stored();
    } catch {
      // The next sync that works forgets them.
    }
  }

  function stop() {
    generation++;
    inFlight?.abort();
  }

  return {
    sync,
    connectionChanged,
    setUser(next: string | undefined) {
      if (next !== userId) stop();
      userId = next;
      sync();
    },
    holding() {
      clearInterval(timer);
      timer = setInterval(() => host.whenAwake(sync), everyMs);
      sync();
    },
    released() {
      clearInterval(timer);
      timer = undefined;
      clearTimeout(retry);
      stop();
    },
    /**
     * Stops syncing an account, and settles once a request already sent for it has finished or been given up on, or
     * at once without `wait`. The returned function lets it sync again, once the account's halt is recorded or given up.
     */
    async halt(user: string, wait = true): Promise<() => void> {
      halting.set(user, (halting.get(user) ?? 0) + 1);
      if (user === userId) {
        // A request already sent can land on the server whether or not it's aborted.
        generation++;
        if (wait && running && !(await settlesWithin(running, lastRequestWaitMs))) {
          // The server takes back a push that lands after its account was deleted.
          inFlight?.abort();
        }
      }
      return () => {
        const left = (halting.get(user) ?? 1) - 1;
        if (left > 0) halting.set(user, left);
        else halting.delete(user);
        sync();
      };
    },
    /** Stops syncing an account whose content was removed, until a page signs it in again. */
    removed(user: string) {
      if (user !== userId) return;
      stop();
      userId = undefined;
    },
  };
}

export type WorkerSync = ReturnType<typeof workerSync>;

function unlessAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    work.then(resolve, reject);
  });
}

function settlesWithin(work: Promise<unknown>, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), ms);
  });
  return Promise.race([work.then(() => true, () => true), timedOut]).finally(() => clearTimeout(timer));
}
