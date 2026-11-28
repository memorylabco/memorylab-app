import { openDatabase, type Database } from '@memorylab/storage';
import type { SAHPoolUtil } from '@sqlite.org/sqlite-wasm';
import { sql } from 'drizzle-orm';

import { createSyncTables, forgetFirstSync } from '../sync/syncStatus';
import { workerSync, type WorkerSync } from '../sync/workerSync';
import { reads, unseenWrites, writes } from './calls';
import type { Broadcast, Call, Reply, SyncSettings, TestAction, ToPage, ToWorker } from './protocol';
import { installPool, openDriver, type WasmDriver } from './wasmDriver';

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
// A write is applied only this long after it was first sent, and its record is kept for longer.
const writeLifeMs = 60 * 60 * 1000;

let name = '';
let lockName = '';
let channel: BroadcastChannel | undefined;
let visible = false;
let unavailable = false;

let pool: SAHPoolUtil | undefined;
let db: WasmDriver | undefined;

type Hold = { lost: boolean };
let hold: Hold | undefined;
let queued: AbortController | undefined;

// Calls from this tab's page that no holder has answered yet.
const pending = new Map<string, Call>();

let work: Promise<unknown> = Promise.resolve();
let idleTimer: ReturnType<typeof setTimeout> | undefined;

let sync: WorkerSync | undefined;
let syncing = false;
const tokens = new Map<string, { resolve: (token: string) => void; reject: (reason: Error) => void }>();

// The storage harness's stand-ins for a holder that stops answering.
let stalled = false;
let muted = false;
let requestsIgnored = 0;
let backlog: (() => void)[] | undefined;
const whenAwake = (task: () => void) => (backlog ? backlog.push(task) : task());

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Runs holder work one call at a time, so letting go of the file never lands inside a call. */
function run<T>(task: () => Promise<T>): Promise<T> {
  const next = work.then(task);
  work = next.catch(() => undefined);
  return next;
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
  queued?.abort();
  queued = undefined;
  const controller = new AbortController();
  if (!steal) queued = controller;
  const held: Hold = { lost: false };
  let granted = false;
  navigator.locks
    .request(lockName, steal ? { steal: true } : { signal: controller.signal }, () => {
      granted = true;
      whenAwake(() => {
        if (queued === controller) queued = undefined;
        hold = held;
        setState();
        sync?.holding();
        void enter(held);
      });
      // Kept until the worker ends with its tab, or another tab takes it.
      return new Promise<void>(() => {});
    })
    .catch(() => {
      if (granted) whenAwake(() => lose(held));
    });
}

function claim() {
  if (!hold && !unavailable && lockName) requestLock(true);
}

async function enter(held: Hold) {
  await run(() => openFor(held)).catch(() => undefined);
  if (held.lost) return;
  broadcast({ type: 'ready' });
  // A tab in view takes over from one out of view that was next in line.
  if (!visible) broadcast({ type: 'hidden' });
  for (const call of [...pending.values()]) {
    pending.delete(call.id);
    fromPage(call);
  }
  scheduleIdle();
}

function lose(held: Hold) {
  held.lost = true;
  if (hold !== held) return;
  hold = undefined;
  setState();
  sync?.released();
  void run(async () => letGo());
  requestLock(false);
}

/** Opens the database file, once the tab that held it before has let go of it. */
async function openFor(held: Hold): Promise<WasmDriver | undefined> {
  clearIdle();
  if (db) return db;
  for (let attempt = 0; !held.lost; attempt++) {
    try {
      if (!pool) pool = await installPool(name);
      else await pool.unpauseVfs();
      break;
    } catch {
      await delay(Math.min(25 * 2 ** attempt, 500));
    }
  }
  if (held.lost || !pool) {
    letGo();
    return undefined;
  }
  const opened = openDatabase(openDriver(pool, file)) as WasmDriver;
  // A resent write finds its first result here, recorded in the write's own transaction.
  opened.run(sql`create table if not exists applied_writes (id text primary key, result text not null, at integer not null)`);
  opened.run(sql`delete from applied_writes where at < ${Date.now() - 2 * writeLifeMs}`);
  createSyncTables(opened);
  db = opened;
  return db;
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
        if (!visible) void run(async () => letGo());
      }),
    idleMs,
  );
}

type StorageFunction = (db: Database, ...args: unknown[]) => unknown;

function execute(database: WasmDriver, call: Call): unknown {
  if (Object.hasOwn(reads, call.name)) {
    return (reads[call.name as keyof typeof reads] as StorageFunction)(database, ...call.args);
  }
  if (!Object.hasOwn(writes, call.name)) throw new Error(`No storage function ${call.name}`);
  const write = writes[call.name as keyof typeof writes] as StorageFunction;
  return database.transaction((tx) => {
    const prior = tx.get<{ result: string }>(sql`select result from applied_writes where id = ${call.id}`);
    if (prior) return JSON.parse(prior.result);
    // Its record, had it been applied, may be gone.
    if (Date.now() - call.sentAt > writeLifeMs) throw new Error('This write is too old to apply. Read again, and write it again.');
    const result = write(tx as unknown as Database, ...call.args) ?? null;
    // A signed-out account's documents mustn't stay in the results, but their ids must, or a resent write applies again.
    if (call.name === 'removeUserData') {
      tx.run(sql`update applied_writes set result = 'null'`);
      forgetFirstSync(tx as unknown as Database, call.args[0] as string);
    }
    tx.run(sql`insert into applied_writes (id, result, at) values (${call.id}, ${JSON.stringify(result)}, ${Date.now()})`);
    return result;
  });
}

/** Answers a call as the holder, or returns nothing if this tab no longer holds the database. */
async function answer(held: Hold, call: Call): Promise<Reply | undefined> {
  try {
    const database = await openFor(held);
    if (!database || held.lost) return undefined;
    const result = execute(database, call);
    if (Object.hasOwn(writes, call.name) && !unseenWrites.has(call.name)) {
      changed();
      if (call.name === 'removeUserData') {
        sync?.removed(call.args[0] as string);
        broadcast({ type: 'removed', userId: call.args[0] as string });
      } else {
        sync?.sync();
      }
    }
    return { id: call.id, ok: true, result };
  } catch (err) {
    return { id: call.id, ok: false, error: message(err) };
  } finally {
    scheduleIdle();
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
      open: (held) => run(() => openFor(held)),
      token: (refresh) =>
        new Promise((resolve, reject) => {
          const id = crypto.randomUUID();
          tokens.set(id, { resolve, reject });
          post({ kind: 'token', id, refresh });
        }),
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
  void run(async () => {
    const reply = await answer(held, call);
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
  void run(async () => {
    const reply = await answer(held, call);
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
      if (visible) claim();
      return;
    case 'changed':
      post({ kind: 'changed' });
      return;
    case 'sync':
      if (hold) sync?.sync();
      return;
    case 'removed':
      sync?.removed(data.userId);
      return;
  }
}

function setVisible(next: boolean) {
  visible = next;
  if (visible) {
    clearIdle();
    claim();
    if (hold) sync?.sync();
  } else if (hold) {
    broadcast({ type: 'hidden' });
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
  requestLock(visible);
}

function test(action: TestAction): unknown {
  switch (action) {
    case 'status':
      return { holder: !!hold, open: !!db, vfs: db?.$client.dbVfsName(), requestsIgnored };
    case 'stall':
      stalled = true;
      return null;
    case 'mute':
      muted = true;
      return null;
    case 'age':
      for (const call of pending.values()) call.sentAt -= 2 * writeLifeMs;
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
      case 'sync':
        return syncSoon();
      case 'call':
        return fromPage(data.call);
      case 'visibility':
        return setVisible(data.visible);
    }
  });
};
