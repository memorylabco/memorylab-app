import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { Call, ToPage, ToWorker } from './protocol';
import { startStorage } from './storage';

/** The browser's worker, which answers nothing until the test does. */
class FakeWorker {
  static latest: FakeWorker;
  onmessage: ((event: { data: ToPage }) => void) | null = null;
  onerror: (() => void) | null = null;
  calls: Call[] = [];
  constructor() {
    FakeWorker.latest = this;
  }
  postMessage(message: ToWorker) {
    if (message.kind === 'call') this.calls.push(structuredClone(message.call));
  }
  say(data: ToPage) {
    this.onmessage?.({ data });
  }
}

const account = (id: string) => ({ id, idToken: async () => 'token' });
const deck = { id: 'deck-1', userId: 'ada', contentType: 'deck', title: 'Latin' } as const;
const keptText = () => JSON.stringify({ ...sessionStorage });

beforeEach(() => {
  sessionStorage.clear();
  vi.stubGlobal('Worker', FakeWorker);
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { query: async () => ({ held: [] }) } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'locks');
});

/** An out-of-date page of ada's, with two writes nothing answers. */
function outOfDatePage() {
  const storage = startStorage();
  storage.setAccount(account('ada'));
  const { latest: worker } = FakeWorker;
  void storage.write('createDocument', deck).catch(() => {});
  void storage.write('renameDeck', 'ada', 'deck-2', 'Greek').catch(() => {});
  worker.say({ kind: 'outOfDate' });
  return { storage, worker };
}

/** The page a reload opens, whose storage refuses both writes. */
function reloadedAndRefused() {
  outOfDatePage();
  const storage = startStorage();
  const { latest: worker } = FakeWorker;
  for (const { id } of worker.calls) worker.say({ kind: 'reply', id, ok: false, error: 'database or disk is full' });
  return { storage, worker };
}

test('the page after a reload sends the unanswered writes again, once they are saved keeping nothing', () => {
  outOfDatePage();

  startStorage();

  const { latest: worker } = FakeWorker;
  expect(worker.calls.map(({ name, args }) => [name, ...args])).toEqual([
    ['createDocument', deck],
    ['renameDeck', 'ada', 'deck-2', 'Greek'],
  ]);
  for (const { id } of worker.calls) worker.say({ kind: 'reply', id, ok: true, result: null });
  expect(keptText()).toBe('{}');
});

test('a write refused after the reload is kept to try again, and said to the account it is for', () => {
  const { storage } = reloadedAndRefused();
  expect(storage.state().replayRefused).toBe(false);

  storage.setAccount(account('ada'));

  expect(storage.state().replayRefused).toBe(true);
  startStorage();
  expect(FakeWorker.latest.calls.map(({ name }) => name)).toEqual(['createDocument', 'renameDeck']);
});

test.each([
  ['signing out', (storage: ReturnType<typeof startStorage>) => storage.setAccount(null)],
  ['another account signing in', (storage: ReturnType<typeof startStorage>) => storage.setAccount(account('grace'))],
  ['another tab removing the account', () => FakeWorker.latest.say({ kind: 'removed', userId: 'ada' })],
])('%s leaves none of an account’s unsaved writes, and says nothing of them', (_, leave) => {
  const { storage } = reloadedAndRefused();
  storage.setAccount(account('ada'));

  leave(storage);

  expect(keptText()).toBe('{}');
  expect(storage.state().replayRefused).toBe(false);
});

test('a write not yet saved when a new release has taken the storage worker away is sent by the page after a reload', () => {
  const storage = startStorage();
  storage.setAccount(account('ada'));
  void storage.write('createDocument', deck).catch(() => {});
  FakeWorker.latest.onerror?.();
  expect(storage.state().unfetched).toBe(true);
  storage.keepForReload();

  startStorage();

  expect(FakeWorker.latest.calls.map(({ name, args }) => [name, ...args])).toEqual([['createDocument', deck]]);
});

test('a worker that has answered before is still there when it reports an error', () => {
  const storage = startStorage();
  FakeWorker.latest.say({ kind: 'state', holder: true });

  FakeWorker.latest.onerror?.();

  expect(storage.state().unfetched).toBe(false);
});

test('a tab without the database code can be used once another tab answers it, until its own next try fails', () => {
  const storage = startStorage();
  const { latest: worker } = FakeWorker;
  worker.say({ kind: 'databaseCode', fetched: false });
  expect(storage.state().unfetched).toBe(true);
  void storage.read('decks', 'ada').catch(() => {});

  worker.say({ kind: 'reply', id: worker.calls[0]!.id, ok: true, result: [] });
  expect(storage.state().unfetched).toBe(false);

  worker.say({ kind: 'databaseCode', fetched: false });
  expect(storage.state().unfetched).toBe(true);
});
