import { changedByLaterRelease, clearRemoved, lacksChanges, openDatabase, type Database } from '@memorylab/storage';
import type { SAHPoolUtil } from '@sqlite.org/sqlite-wasm';
import { sql } from 'drizzle-orm';

import { forgetPageBefore } from '../offline/kept';
import { keepsForOffline } from '../offline/setting';
import { createSyncTables, finishFirstSync } from '../sync/syncStatus';
import { workerSync, type WorkerSync } from '../sync/workerSync';
import { createV1LeftoversTables } from '../v1Leftovers/leftovers';
import { accountOf } from './accountOf';
import { createAccountTables, haltAccount, isHalted, removeAccount, resumeAccount, signInAccount } from './accounts';
import { applyOnce, openAppliedWrites } from './appliedWrites';
import { reads, unseenWrites, writes } from './calls';
import type { Broadcast, Call, Reply, SyncSettings, TestAction, ToPage, ToWorker } from './protocol';
import { fillPool, installPool, openDriver, SqliteUnfetched, type WasmDriver } from './wasmDriver';

// One of these runs for each tab. The one holding the database's Web Lock opens the file and answers every tab's calls.

const scope = self as unknown as {
  postMessage(message: ToPage): void;
  onmessage: ((event: MessageEvent<ToWorker>) => void) | null;
};
const post = (message: ToPage) => scope.postMessage(message);

const tab = crypto.randomUUID();
const file = '/storage.db';
// A browser freezes a tab only after minutes out of view, by when its worker has let the file go.
const idleMs = 1000;
// Most pages are gone well within this, and one that stays, as for a download, needs its reads again.
const leavingMs = 3000;
const turnEveryMs = 5;

let name = '';
let lockName = '';
// Held by this worker alone, so the lock manager's list of holders shows this worker's client id.
let selfLockName = '';
let channel: BroadcastChannel | undefined;
let visible = false;
let unavailable = false;
// Set for good once this tab finds the database changed by a later release: only that release's tabs open it.
let outOfDate = false;

let pool: SAHPoolUtil | undefined;
let db: WasmDriver | undefined;

type Hold = { lost: boolean };
let hold: Hold | undefined;
let queued: AbortController | undefined;
// Losing a lock request this tab has since replaced, as when it takes the lock from itself, loses nothing.
let requests = 0;
let releaseLock = () => {};

// Calls from this tab's page that no holder has answered yet.
const pending = new Map<string, Call>();

let work: Promise<unknown> = Promise.resolve();
// Firefox crashes the tab when its page goes while the worker is using a file, so only what would be lost runs until this settles.
let leaving: Promise<void> | undefined;
let idleTimer: ReturnType<typeof setTimeout> | undefined;

let sync: WorkerSync | undefined;
let syncing = false;
const tokens = new Map<string, { resolve: (token: string) => void; reject: (reason: Error) => void }>();

// The storage harness's stand-ins for a holder that stops answering, or hears late that its lock was taken.
let stalled = false;
let muted = false;
let requestsIgnored = 0;
let filesHeld: (() => void)[] | undefined;
let fileChanges = 0;
let backlog: (() => void)[] | undefined;
let unheard: (() => void)[] | undefined;
const whenAwake = (task: () => void) => (backlog ? backlog.push(task) : task());

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

const turns = new MessageChannel();
const turnsWaiting: (() => void)[] = [];
let turnedAt = -Infinity;
turns.port1.onmessage = () => {
  turnedAt = performance.now();
  turnsWaiting.shift()?.();
};
/** Settles once the worker has taken in what its page had sent it by now, which work run back to back would keep waiting. */
const turn = () =>
  new Promise<void>((resolve) => {
    turnsWaiting.push(resolve);
    turns.port2.postMessage(null);
  });

// Work waiting its turn that runs even as the page is left.
let urgent = 0;
let urgentCame = () => {};

/** What work returns to wait until the page isn't being left, and then run again. */
const later = Symbol();

/**
 * Runs holder work one call at a time, so letting go of the file never lands inside a call. While the page is being
 * left, work waits to see whether it stays, unless it runs `evenLeaving`.
 */
function run<T>(task: () => Promise<T | typeof later>, { evenLeaving = false } = {}): Promise<T> {
  const next = work.then(async () => {
    // Quick reads run together, as the page draws once for answers that come together.
    if (!evenLeaving && performance.now() - turnedAt > turnEveryMs) await turn();
    return leaving && !evenLeaving ? later : task();
  });
  work = next.catch(() => undefined);
  if (evenLeaving) {
    urgent++;
    urgentCame();
    void work.then(() => urgent--);
  }
  return next.then((result) => (result === later ? stays().then(() => run(task)) : result));
}

/** Settles once the page isn't being left. */
async function stays() {
  await turn();
  while (leaving) await leaving;
}

/** Settles once the page isn't being left, or a write waits for the database to open. */
async function mayOpen() {
  await turn();
  while (leaving && urgent === 0) await Promise.race([leaving, new Promise<void>((came) => (urgentCame = came))]);
}

function leave() {
  const until = delay(leavingMs).then(() => {
    if (leaving === until) leaving = undefined;
  });
  leaving = until;
}

function broadcast(message: Broadcast) {
  channel?.postMessage(message);
}

function setState() {
  post({ kind: 'state', holder: !!hold });
}

async function lastingStorage(): Promise<boolean> {
  try {
    const root = await navigator.storage.getDirectory();
    const probe = await root.getFileHandle(`.probe-${tab}`, { create: true });
    try {
      const handle = await (probe as unknown as { createSyncAccessHandle(): Promise<{ close(): void }> }).createSyncAccessHandle();
      handle.close();
    } finally {
      await root.removeEntry(probe.name);
    }
    return true;
  } catch {
    return false;
  }
}

function requestLock(steal: boolean) {
  if (outOfDate) return;
  queued?.abort();
  queued = undefined;
  const controller = new AbortController();
  if (!steal) queued = controller;
  const request = ++requests;
  let granted = false;
  navigator.locks
    .request(lockName, steal ? { steal: true } : { signal: controller.signal }, () => {
      granted = true;
      whenAwake(() => {
        if (queued === controller) queued = undefined;
        take();
      });
      // Kept until the worker ends with its tab, another tab takes it, or this tab finds itself out of date.
      return new Promise<void>((release) => (releaseLock = release));
    })
    .catch(() => {
      if (!granted) return;
      const hear = () =>
        whenAwake(() => {
          if (request === requests) lose();
        });
      if (unheard) unheard.push(hear);
      else hear();
    });
}

/** Takes the database for a tab in view, unless it already holds it. */
async function claim() {
  if (!visible || unavailable || outOfDate || !lockName) return;
  if (hold && (await holdsLock())) return;
  if (visible) requestLock(true);
}

/** Tells the tabs in view to take the database from this one, out of view. */
async function sayHidden() {
  if (!visible && hold && (await holdsLock()) && !visible) broadcast({ type: 'hidden' });
}

/** Whether this worker holds the database's lock as the lock manager has it now, not as this worker last heard. */
async function holdsLock(): Promise<boolean> {
  const { held = [] } = await navigator.locks.query();
  const self = held.find((lock) => lock.name === selfLockName)?.clientId;
  return self !== undefined && held.some((lock) => lock.name === lockName && lock.clientId === self);
}

function take() {
  if (!hold) {
    hold = { lost: false };
    setState();
    sync?.holding();
  }
  void enter(hold);
}

// Every page makes these as it opens, so the next page makes again one lost with this page.
const madeByEveryPage = new Set(['signInAccount', 'finishFirstSync']);
/** Whether a call changes something, which would be lost if its page went before it ran. */
const outlivesPage = (call: Call) => !Object.hasOwn(reads, call.name) && !madeByEveryPage.has(call.name);

async function enter(held: Hold) {
  const options = { evenLeaving: [...pending.values()].some(outlivesPage) };
  await run(() => openFor(held, options), options).catch(() => undefined);
  if (held.lost) return;
  broadcast({ type: 'ready' });
  // A tab in view takes over from one out of view that was next in line.
  void sayHidden();
  for (const call of [...pending.values()]) {
    pending.delete(call.id);
    fromPage(call);
  }
  scheduleIdle();
}

function lose() {
  const held = hold;
  if (!held) return;
  held.lost = true;
  hold = undefined;
  setState();
  sync?.released();
  void run(async () => letGo(), { evenLeaving: true });
  requestLock(false);
}

/** Leaves the database, and this tab's calls, to the tabs of the later release that changed it. */
function leaveToLaterRelease(held: Hold) {
  outOfDate = true;
  letGo();
  held.lost = true;
  hold = undefined;
  setState();
  sync?.released();
  releaseLock();
  post({ kind: 'outOfDate' });
}

/** Opens the database file, once the tab that held it before has let go of it. */
// Kept across holds, as another tab can take the database before this one's next try.
let unfetched = false;

async function openFor(held: Hold, { evenLeaving = false } = {}): Promise<WasmDriver | undefined> {
  clearIdle();
  if (db) return db;
  const ready = async () => (evenLeaving ? undefined : mayOpen());
  for (let attempt = 0; !held.lost; attempt++) {
    try {
      // Kept once installed, even when it can't be filled, so letting go of the file releases it.
      if (!pool) pool = await installPool(name, ready);
      else await pool.unpauseVfs();
      await fillPool(pool);
      if (unfetched) post({ kind: 'databaseCode', fetched: true });
      unfetched = false;
      break;
    } catch (error) {
      if (error instanceof SqliteUnfetched) {
        post({ kind: 'databaseCode', fetched: false });
        unfetched = true;
        await delay(5000);
      } else await delay(Math.min(25 * 2 ** attempt, 500));
    }
  }
  await ready();
  if (held.lost || !pool) {
    letGo();
    return undefined;
  }
  const driver = openDriver(pool, file);
  if (changedByLaterRelease(driver)) {
    driver.$client.close();
    leaveToLaterRelease(held);
    return undefined;
  }
  if (keepsForOffline && lacksChanges(driver)) {
    await forgetPageBefore(self.location.pathname).catch(() => undefined);
    if (held.lost) {
      driver.$client.close();
      letGo();
      return undefined;
    }
  }
  const opened = openDatabase(driver) as WasmDriver;
  // Each transaction waits for the disk several times.
  opened.transaction((transaction) => {
    const tx = transaction as unknown as Database;
    openAppliedWrites(tx);
    createSyncTables(tx);
    createAccountTables(tx);
    createV1LeftoversTables(tx);
  });
  clearFiles(opened);
  db = opened;
  return db;
}

/** Clears removed accounts' text from the files. A try that fails is made again when the database next opens. */
function clearFiles(database: WasmDriver) {
  try {
    clearRemoved(database);
  } catch {
    // The account has already gone from the database, so its tabs must still sign out.
  }
}

function letGo() {
  db?.$client.close();
  db = undefined;
  if (pool && !pool.isPaused()) pool.pauseVfs();
}

function clearIdle() {
  if (idleTimer !== undefined) clearTimeout(idleTimer);
  idleTimer = undefined;
}

function scheduleIdle() {
  clearIdle();
  if (visible || !hold || syncing) return;
  idleTimer = setTimeout(
    () =>
      whenAwake(() => {
        if (!visible) void run(async () => letGo(), { evenLeaving: true });
      }),
    idleMs,
  );
}

type StorageFunction = (db: Database, ...args: unknown[]) => unknown;

/** The calls sign-out and account deletion make, which take writes for a halted account. */
const accountCalls = {
  haltAccount,
  resumeAccount,
  signInAccount,
  removeAccount,
  removeUserData: (db: Database, userId: string) => void removeAccount(db, userId),
  // The app harness opens screens on content that never synced, as a browser whose first sync finished long ago.
  ...(import.meta.env.MODE === 'harness' ? { finishFirstSync } : {}),
} as Record<string, StorageFunction>;
/** The calls that first stop syncing their account and wait for a request already sent. */
const waitsForSync = new Set(['haltAccount', 'removeAccount', 'removeUserData']);

const removes = (call: Call, result: unknown) => call.name === 'removeUserData' || (call.name === 'removeAccount' && result === true);

function execute(database: WasmDriver, call: Call): unknown {
  if (Object.hasOwn(reads, call.name)) {
    return (reads[call.name as keyof typeof reads] as StorageFunction)(database, ...call.args);
  }
  const account = Object.hasOwn(accountCalls, call.name);
  if (!account && !Object.hasOwn(writes, call.name)) throw new Error(`No storage function ${call.name}`);
  const write = account ? accountCalls[call.name] : (writes[call.name as keyof typeof writes] as StorageFunction);
  return applyOnce(database, call, (tx) => {
    // A tab that hasn't heard of a sign-out yet can still be writing for the account.
    const owner = accountOf(call.args);
    if (!account && owner !== undefined && isHalted(tx as unknown as Database, owner)) {
      throw new Error('This account is signed out in this browser.');
    }
    const result = write(tx as unknown as Database, ...call.args) ?? null;
    // A signed-out account's documents mustn't stay in the results, but their ids must, or a resent write applies again.
    if (removes(call, result)) tx.run(sql`update applied_writes set result = 'null'`);
    return result;
  });
}

/** Answers a call as the holder, or returns nothing if this tab no longer holds the database. */
async function answer(held: Hold, call: Call, options: { evenLeaving: boolean }): Promise<Reply | undefined | typeof later> {
  try {
    const database = await openFor(held, options);
    // A write can have had the database opened though the page is being left.
    if (leaving && !options.evenLeaving) return later;
    if (!database || held.lost) return undefined;
    const result = execute(database, call);
    if (removes(call, result)) {
      const userId = call.args[0] as string;
      clearFiles(database);
      changed();
      sync?.removed(userId);
      broadcast({ type: 'removed', userId });
      post({ kind: 'removed', userId });
    } else if (call.name === 'resumeAccount' || call.name === 'signInAccount') {
      if (result) sync?.sync();
    } else if (Object.hasOwn(writes, call.name) && !unseenWrites.has(call.name)) {
      changed();
      sync?.sync();
    }
    return { id: call.id, ok: true, result };
  } catch (err) {
    return { id: call.id, ok: false, error: message(err) };
  } finally {
    scheduleIdle();
  }
}

/** Answers a call as the holder, first halting the account's sync for a call that must wait for its last request. */
async function respond(held: Hold, call: Call): Promise<Reply | undefined> {
  // A push under way leaves its edits unsent, so a removal only once they're sent deletes nothing while it lasts.
  const wait = !(call.name === 'removeAccount' && (call.args[1] as { ifSent?: boolean } | undefined)?.ifSent);
  const release = waitsForSync.has(call.name) ? await sync?.halt(call.args[0] as string, wait) : undefined;
  try {
    const options = { evenLeaving: outlivesPage(call) };
    return await run(() => answer(held, call, options), options);
  } finally {
    release?.();
  }
}

function changed() {
  broadcast({ type: 'changed' });
  post({ kind: 'changed' });
}

function startSync(settings: SyncSettings) {
  sync = workerSync(
    {
      hold: () => hold,
      open: (held) =>
        run(async () => {
          const database = await openFor(held);
          return leaving ? later : database;
        }),
      token: (refresh, signal) =>
        new Promise((resolve, reject) => {
          const id = crypto.randomUUID();
          tokens.set(id, { resolve, reject });
          signal.addEventListener('abort', () => tokens.delete(id), { once: true });
          post({ kind: 'token', id, refresh });
        }),
      stays,
      stored: changed,
      busy(busy) {
        syncing = busy;
        if (busy) clearIdle();
        else scheduleIdle();
      },
      whenAwake,
    },
    settings,
  );
}

function fromToken(data: Extract<ToWorker, { kind: 'token' }>) {
  const waiting = tokens.get(data.id);
  tokens.delete(data.id);
  if ('token' in data) waiting?.resolve(data.token);
  else waiting?.reject(new Error(data.error));
}

/** Syncs now if this tab holds the database, or asks the tab that does. */
function syncSoon() {
  if (hold) sync?.sync();
  else broadcast({ type: 'sync' });
}

function send(call: Call) {
  pending.set(call.id, call);
  broadcast({ type: 'request', from: tab, call });
}

function fromPage(call: Call) {
  if (unavailable) {
    post({ kind: 'reply', id: call.id, ok: false, error: 'This browser keeps no lasting storage' });
    return;
  }
  const held = hold;
  if (!held) return send(call);
  void respond(held, call).then((reply) => {
    if (reply) post({ kind: 'reply', ...reply });
    else send(call);
  });
}

function fromTab(from: string, call: Call) {
  const held = hold;
  if (!held) return;
  if (stalled) {
    requestsIgnored++;
    return;
  }
  void respond(held, call).then((reply) => {
    if (reply && !muted) broadcast({ type: 'reply', to: from, ...reply });
  });
}

function onBroadcast(data: Broadcast) {
  switch (data.type) {
    case 'request':
      return fromTab(data.from, data.call);
    case 'reply': {
      const { type: _, to, ...reply } = data;
      if (to === tab && pending.delete(reply.id)) post({ kind: 'reply', ...reply });
      return;
    }
    // A call sent to a holder that closed before answering, or to no holder, waits for the next one.
    case 'ready':
      for (const call of [...pending.values()]) send(call);
      return;
    case 'hidden':
      return void claim();
    case 'changed':
      post({ kind: 'changed' });
      return;
    case 'sync':
      if (hold) sync?.sync();
      return;
    case 'removed':
      sync?.removed(data.userId);
      post({ kind: 'removed', userId: data.userId });
      return;
  }
}

function setVisible(next: boolean) {
  visible = next;
  if (visible) {
    clearIdle();
    void claim();
    if (hold) sync?.sync();
  } else if (hold) {
    void sayHidden();
    scheduleIdle();
  }
}

async function start(databaseName: string, startsVisible: boolean, settings: SyncSettings | undefined) {
  name = databaseName;
  visible = startsVisible;
  if (settings) startSync(settings);
  channel = new BroadcastChannel(`${name}-storage`);
  channel.onmessage = ({ data }: MessageEvent<Broadcast>) => whenAwake(() => onBroadcast(data));

  const lasting = await lastingStorage();
  post({ kind: 'state', holder: false, lasting });
  if (!lasting) {
    unavailable = true;
    for (const call of [...pending.values()]) {
      pending.delete(call.id);
      fromPage(call);
    }
    return;
  }
  lockName = `${name}-database`;
  selfLockName = `${lockName}-${tab}`;
  void navigator.locks.request(selfLockName, () => new Promise<void>(() => {}));
  requestLock(visible);
}

/** Ends this worker at its nth change to a file, letting none of the later ones through. */
function crashAt(change: number) {
  const handle = (self as unknown as { FileSystemSyncAccessHandle: { prototype: Record<string, (...args: unknown[]) => unknown> } })
    .FileSystemSyncAccessHandle.prototype;
  fileChanges = 0;
  for (const name of ['write', 'truncate', 'flush']) {
    const real = handle[name];
    handle[name] = function (...args) {
      if (++fileChanges < change) return real.apply(this, args);
      self.close();
      throw new Error('The worker has ended');
    };
  }
}

function test(action: TestAction): unknown {
  if (action.startsWith('crash:')) {
    crashAt(Number(action.slice('crash:'.length)));
    return null;
  }
  switch (action) {
    case 'status':
      return {
        holder: !!hold,
        open: !!db,
        vfs: db?.$client.dbVfsName(),
        requestsIgnored,
        filesHeld: filesHeld?.length ?? 0,
        fileChanges,
      };
    case 'stall':
      stalled = true;
      return null;
    case 'mute':
      muted = true;
      return null;
    case 'age':
      for (const call of pending.values()) call.sentAt -= 2 * 60 * 60 * 1000;
      return null;
    case 'deafen':
      unheard = [];
      return null;
    case 'hear': {
      const news = unheard ?? [];
      unheard = undefined;
      for (const hear of news) hear();
      return null;
    }
    // A pool file the browser is slow to make and then refuses, as when the origin's storage is full.
    case 'holdFiles': {
      const getFileHandle = FileSystemDirectoryHandle.prototype.getFileHandle;
      const held: (() => void)[] = (filesHeld = []);
      FileSystemDirectoryHandle.prototype.getFileHandle = function (name, options) {
        if (this.name !== '.opaque' || !options?.create || filesHeld !== held) return getFileHandle.call(this, name, options);
        return new Promise((_, reject) =>
          held.push(() => reject(new DOMException('The quota has been exceeded.', 'QuotaExceededError'))),
        );
      };
      return null;
    }
    case 'refuseFiles': {
      const held = filesHeld ?? [];
      filesHeld = undefined;
      for (const refuse of held) refuse();
      return null;
    }
    // A disk busy with other work. The real flush is left out, as it can be slow itself.
    case 'slowDisk': {
      const { prototype } = (self as unknown as { FileSystemSyncAccessHandle: { prototype: { flush(): void } } }).FileSystemSyncAccessHandle;
      prototype.flush = () => {
        const until = performance.now() + 150;
        while (performance.now() < until);
      };
      return null;
    }
    // WebKit now and then never says it has finished compiling WebAssembly.
    case 'loseCompiling':
      for (const name of ['compile', 'compileStreaming', 'instantiate', 'instantiateStreaming'] as const) {
        WebAssembly[name] = () => new Promise<never>(() => {});
      }
      return null;
    case 'freeze':
      backlog = [];
      return null;
    case 'thaw': {
      const tasks = backlog ?? [];
      backlog = undefined;
      for (const task of tasks) task();
      return null;
    }
  }
}

scope.onmessage = ({ data }) => {
  if (data.kind === 'test') {
    if (import.meta.env.MODE !== 'harness') return;
    if (data.action === 'thaw' || !backlog) post({ kind: 'test', id: data.id, result: test(data.action) });
    else backlog.push(() => post({ kind: 'test', id: data.id, result: test(data.action) }));
    return;
  }
  whenAwake(() => {
    switch (data.kind) {
      case 'start':
        void start(data.name, data.visible, data.sync);
        return;
      case 'account':
        return sync?.setUser(data.userId ?? undefined);
      case 'token':
        return fromToken(data);
      case 'connection':
        return void sync?.connectionChanged().finally(scheduleIdle);
      case 'sync':
        return syncSoon();
      case 'leaving':
        return leave();
      case 'call':
        return fromPage(data.call);
      case 'visibility':
        return setVisible(data.visible);
    }
  });
};
