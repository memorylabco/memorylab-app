import { nodeStorage } from './nodeStorage';
import { createAccountTables, haltAccount, removeAccount, resumeAccount } from '../storage/accounts';
import type { ReadName, WriteName } from '../storage/calls';
import type { Storage } from '../storage/storage';
import { createSyncTables, finishFirstSync } from '../sync/syncStatus';
import { createV1LeftoversTables } from '../v1Leftovers/leftovers';

export type SentWrite = { name: WriteName; args: unknown[] };

/**
 * The storage worker's calls run on better-sqlite3 in this thread. `hold()` makes every write wait, still to run
 * for real, until the test releases it. `refuse()` fails every call, as the worker does where the browser keeps no
 * lasting storage, and `refuseNext()` fails the next write of a name, as it does when SQLite throws.
 * `refuseReads()` fails every read from then on, while writes still run, and `refuseNextRead()` the next read of a name. `holdReads(name)` makes reads of one name wait,
 * still to run for real, until the test releases them.
 * `holdReplies()` lets writes run but keeps their replies until `releaseReply()` lets the oldest arrive, or
 * `releaseNewestReply()` the newest.
 * `sent` keeps every write in the order it was sent.
 *
 * Each user's first sync has already finished in this browser, unless `firstSyncFinished` is false. Each user reads as
 * having completed onboarding, with no settings saved, unless `onboardingCompleted` is false. With `lasting` false the
 * browser keeps no lasting storage, and with `persisted` false it declined to keep this site's.
 */
export function testStorage({ firstSyncFinished = true, onboardingCompleted = true, lasting = true, persisted = true } = {}) {
  const { db, storage: calls } = nodeStorage();
  createSyncTables(db);
  createAccountTables(db);
  createV1LeftoversTables(db);
  const listeners = new Set<() => void>();
  const savedListeners = new Set<(args: unknown[]) => void>();
  const removedListeners = new Set<(userId: string) => void>();
  const sent: SentWrite[] = [];
  const refusedNext = new Set<WriteName>();
  const refusedNextRead = new Set<ReadName>();
  const heldReplies: (() => void)[] = [];
  let holdingReplies = false;
  let held: Promise<void> | undefined;
  let refusal: string | undefined = lasting ? undefined : 'This browser keeps no lasting storage';
  let readRefusal: string | undefined;
  const heldReads = new Map<ReadName, { waiting: number; until: Promise<void> }>();
  const refused = () => (refusal ? Promise.reject(new Error(refusal)) : undefined);
  const state = { holder: true, lasting, persisted, outOfDate: false, answered: true, unsentKept: true, replayRefused: false };
  const seen = new Set<string>();
  // Marked once, so a removed account's first sync stays unfinished.
  const synced = (args: unknown[]) => {
    const userId = args[0];
    if (!firstSyncFinished || typeof userId !== 'string' || seen.has(userId)) return;
    seen.add(userId);
    finishFirstSync(db, userId);
  };
  const reply = () => (holdingReplies ? new Promise<void>((release) => heldReplies.push(release)) : undefined);

  const storage: Storage = {
    read: (name, ...args) => {
      synced(args);
      const hold = heldReads.get(name);
      if (hold) hold.waiting++;
      return (
        refused() ??
        (readRefusal || refusedNextRead.delete(name)
          ? Promise.reject(new Error(readRefusal ?? `${name} failed`))
          : (hold?.until ?? Promise.resolve()).then(() =>
              onboardingCompleted && name === 'onboardingCompleted' ? (true as never) : calls.read(name, ...args),
            ))
      );
    },
    async write(name, ...args) {
      synced(args);
      sent.push({ name, args });
      if (refusedNext.delete(name)) {
        await reply();
        throw new Error(`${name} failed`);
      }
      await held;
      await refused();
      const result = await calls.write(name, ...args);
      for (const listener of listeners) listener();
      await reply();
      for (const listener of savedListeners) listener(args);
      return result;
    },
    onSaved(listener) {
      savedListeners.add(listener);
      return () => {
        savedListeners.delete(listener);
      };
    },
    onChange(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    state: () => state,
    onState: () => () => {},
    setAccount() {},
    sync() {},
    async haltAccount(userId) {
      await refused();
      const deletion = crypto.randomUUID();
      haltAccount(db, userId, deletion);
      return async () => void resumeAccount(db, userId, deletion);
    },
    async removeAccount(userId, options) {
      synced([userId]);
      await refused();
      const removed = db.transaction((tx) => removeAccount(tx as unknown as typeof db, userId, options));
      if (!removed) return false;
      for (const listener of listeners) listener();
      for (const listener of removedListeners) listener(userId);
      return true;
    },
    onRemoved(listener) {
      removedListeners.add(listener);
      return () => {
        removedListeners.delete(listener);
      };
    },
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

  /** Holds reads of `name` until `release()`; `waiting()` counts the reads it has held. */
  function holdReads(name: ReadName) {
    let release!: () => void;
    const hold = {
      waiting: 0,
      until: new Promise<void>((resolve) => {
        release = () => {
          heldReads.delete(name);
          resolve();
        };
      }),
    };
    heldReads.set(name, hold);
    return Object.assign(() => release(), { waiting: () => hold.waiting });
  }

  const refuse = (message: string) => {
    refusal = message;
  };

  return {
    db,
    storage,
    sent,
    hold,
    holdReads,
    refuse,
    refuseNext: (name: WriteName) => refusedNext.add(name),
    refuseNextRead: (name: ReadName) => refusedNextRead.add(name),
    refuseReads: (message: string) => {
      readRefusal = message;
    },
    holdReplies: () => {
      holdingReplies = true;
    },
    releaseReply: () => heldReplies.shift()?.(),
    releaseNewestReply: () => heldReplies.pop()?.(),
  };
}
