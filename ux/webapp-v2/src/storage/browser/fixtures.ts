import { test as base, expect, type Page, type TestInfo } from '@playwright/test';
import { join } from 'node:path';

import { startContentApi, type ContentApi } from './contentApi';
import type { CallArgs, CallResult, ReadName, WriteName } from '../calls';
import type { AppHarness } from '../harness/app';
import type { Harness } from '../harness/harness';
import type { TestAction } from '../protocol';

declare global {
  interface Window {
    harness: Harness;
    app: AppHarness;
    setVisibility(state: DocumentVisibilityState): void;
  }
}

// Headless browsers show every page as visible, so each test sets its pages' visibility itself.
function fakeVisibility() {
  let state: DocumentVisibilityState = new URLSearchParams(location.search).has('hidden') ? 'hidden' : 'visible';
  Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: () => state });
  Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get: () => state === 'hidden' });
  window.setVisibility = (next) => {
    state = next;
    document.dispatchEvent(new Event('visibilitychange'));
  };
}

export type Tab = ReturnType<typeof tabOf>;

function tabOf(page: Page) {
  return {
    page,
    notes: page.getByTestId('notes'),
    lasting: page.getByTestId('lasting'),
    received: page.getByTestId('received'),
    finished: page.getByTestId('finished'),
    unsent: page.getByTestId('unsent'),
    read: <N extends ReadName>(name: N, ...args: CallArgs<N>) =>
      page.evaluate(([name, args]) => window.harness.storage.read(name as never, ...(args as [never])), [name, args] as const) as Promise<
        CallResult<N>
      >,
    write: <N extends WriteName>(name: N, ...args: CallArgs<N>) =>
      page.evaluate(([name, args]) => window.harness.storage.write(name as never, ...(args as [never])), [name, args] as const) as Promise<
        CallResult<N>
      >,
    fire: <N extends WriteName>(key: string, name: N, ...args: CallArgs<N>) =>
      page.evaluate(([key, name, args]) => window.harness.fire(key, name, ...args), [key, name, args] as const),
    /** The fired call's outcome once a holder answers it. */
    settled: async (key: string, timeout = 15_000) => {
      await expect.poll(() => page.evaluate((key) => window.harness.fired(key)?.settled, key), { timeout }).toBe(true);
      return page.evaluate((key) => window.harness.fired(key)!, key);
    },
    /** How many times this tab's screens were told to read again. */
    changes: () => page.evaluate(() => window.harness.changes),
    holder: () => page.evaluate(() => window.harness.storage.state().holder),
    holds: (timeout = 15_000) =>
      expect.poll(() => page.evaluate(() => window.harness.storage.state().holder), { timeout }).toBe(true),
    state: () => page.evaluate(() => window.harness.storage.state()),
    setVisible: (visible: boolean) => page.evaluate((state) => window.setVisibility(state), (visible ? 'visible' : 'hidden') as DocumentVisibilityState),
    /** Gives the ID token Firebase would return from its cache, and the one it would return when made to refresh. */
    setToken: (cached: string, refreshed = cached) =>
      page.evaluate(([cached, refreshed]) => window.harness.setToken(cached, refreshed), [cached, refreshed] as const),
    /** As the browser tells a page its connection is back. */
    online: () => page.evaluate(() => window.dispatchEvent(new Event('online'))),
    reload: async () => {
      await page.reload();
      await page.waitForFunction(() => 'harness' in window);
    },
    test: (action: TestAction) => page.evaluate((action) => window.harness.storage.test(action), action) as Promise<Status>,
    close: () => page.close(),
  };
}

function fillDrafts() {
  const setItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key: string, value: string) {
    if (key.startsWith('memorylab-draft/') || key.startsWith('memorylab-form/')) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    setItem.call(this, key, value);
  };
}

export type AppTab = ReturnType<typeof appOf>;

function appOf(page: Page) {
  return {
    page,
    title: page.getByRole('textbox', { name: 'Title' }),
    editor: page.getByRole('textbox', { name: 'Note' }),
    status: page.getByRole('status'),
    path: () => page.evaluate(() => window.app.path()),
    /** Goes back, as the browser's Back button does. */
    back: () => page.evaluate(() => window.app.back()),
    read: <N extends ReadName>(name: N, ...args: CallArgs<N>) =>
      page.evaluate(([name, args]) => window.app.storage.read(name as never, ...(args as [never])), [name, args] as const) as Promise<
        CallResult<N>
      >,
    write: <N extends WriteName>(name: N, ...args: CallArgs<N>) =>
      page.evaluate(([name, args]) => window.app.storage.write(name as never, ...(args as [never])), [name, args] as const) as Promise<
        CallResult<N>
      >,
    holds: (timeout = 15_000) => expect.poll(() => page.evaluate(() => window.app.storage.state().holder), { timeout }).toBe(true),
    test: (action: TestAction) => page.evaluate((action) => window.app.storage.test(action), action),
    /** Starts one of the account's actions and returns at once. */
    fire: (key: string, action: AccountAction) => page.evaluate(([key, action]) => window.app.act(key, action), [key, action] as const),
    /** Gives up waiting for a fired "Send them, then sign out". */
    cancel: (key: string) => page.evaluate((key) => window.app.cancel(key), key),
    /** Whether the fired action has finished, and how. */
    outcome: (key: string) => page.evaluate((key) => window.app.acted(key), key),
    settled: async (key: string, timeout = 15_000) => {
      await expect.poll(() => page.evaluate((key) => window.app.acted(key)?.settled, key), { timeout }).toBe(true);
      return page.evaluate((key) => window.app.acted(key)!, key);
    },
    /** The count of unsent edits the account offers the sign-out warning. */
    unsent: () => page.evaluate(() => window.app.unsent()),
    online: () => page.evaluate(() => window.dispatchEvent(new Event('online'))),
    drafts: () => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('memorylab-draft'))),
    close: () => page.close(),
  };
}

type AccountAction = Parameters<AppHarness['act']>[1];

export type Status = { holder: boolean; vfs?: string; open: boolean; requestsIgnored: number; filesHeld: number; fileChanges: number };

type OpenOptions = {
  hidden?: boolean;
  user?: string;
  /** Signs the tab in with this ID token, so it syncs with the test's content API. */
  token?: string;
  syncEveryMs?: number;
  /** How long a sign-out waits for a request already sent. */
  lastRequestWaitMs?: number;
  /** How long a request goes unanswered before sync gives up on it. */
  requestWaitMs?: number;
};

type Fixtures = {
  /** The content API the tabs sync with, holding the documents of `apiUser`. */
  api: ContentApi;
  apiUser: string;
  /** The sync test host to send the content API's requests on to, in place of documents in memory. */
  upstream: string | undefined;
  /** Opens pages of the storage harness on one database of this test's own. */
  tabs: {
    open(options?: OpenOptions): Promise<Tab>;
    /** Opens the app's screens at a path, signed in as `user`, on the same database. */
    /** `draftsFull` makes every draft and unsaved form this page writes fail, as when localStorage is full. */
    /** `token` signs it in to the test's content API, as `open` does. */
    /** Without `onboarding`, every account reads as having completed onboarding. */
    openApp(
      path: string,
      options?: {
        hidden?: boolean;
        onboarding?: boolean;
        user?: string;
        draftsFull?: boolean;
        token?: string;
        syncEveryMs?: number;
        lastRequestWaitMs?: number;
        requestWaitMs?: number;
        /** How long syncing fails before the top bar says so. */
        failingAfterMs?: number;
      },
    ): Promise<AppTab>;
    name: string;
  };
};

/** A folder for the test's browser profile, named by its id. */
export function profileDir(testInfo: TestInfo) {
  // WebKit on Linux won't launch with a path outside ASCII, which the title can put in testInfo.outputPath().
  return join(process.env.BROWSER_PROFILES ?? join(testInfo.project.outputDir, 'profiles'), `${testInfo.testId}-${testInfo.repeatEachIndex}-${testInfo.retry}`);
}

export const test = base.extend<Fixtures>({
  // WebKit keeps no origin private file system for a context without a profile on disk, as in Safari's private windows.
  context: async ({ baseURL, browserName, playwright }, use, testInfo) => {
    const context = await playwright[browserName].launchPersistentContext(profileDir(testInfo), { baseURL });
    await use(context);
    await context.close();
  },
  apiUser: ['alice', { option: true }],
  upstream: [undefined, { option: true }],
  api: async ({ apiUser, upstream }, use) => {
    const api = await startContentApi({ userId: apiUser, upstream });
    await use(api);
    await api.close();
  },
  tabs: async ({ context, api }, use, testInfo) => {
    await context.addInitScript(fakeVisibility);
    // Playwright's WebKit keeps OPFS outside its profiles, so a database from an earlier run can still be there.
    const name = `test-${testInfo.testId}-${Date.now()}`;
    await use({
      name,
      async open({ hidden = false, user, token, syncEveryMs, lastRequestWaitMs, requestWaitMs } = {}) {
        const page = await context.newPage();
        const query = new URLSearchParams({ db: name, ...(user ? { user } : {}) });
        if (hidden) query.set('hidden', '');
        if (token) {
          query.set('api', api.url);
          query.set('token', token);
        }
        if (syncEveryMs) query.set('syncEveryMs', String(syncEveryMs));
        if (lastRequestWaitMs) query.set('lastRequestWaitMs', String(lastRequestWaitMs));
        if (requestWaitMs) query.set('requestWaitMs', String(requestWaitMs));
        await page.goto(`/src/storage/harness/harness.html?${query}`);
        await page.waitForFunction(() => 'harness' in window);
        return tabOf(page);
      },
      async openApp(path, { hidden = false, onboarding = false, user, draftsFull = false, token, syncEveryMs, lastRequestWaitMs, requestWaitMs, failingAfterMs } = {}) {
        const page = await context.newPage();
        if (draftsFull) await page.addInitScript(fillDrafts);
        const query = new URLSearchParams({ db: name, path, ...(user ? { user } : {}) });
        if (hidden) query.set('hidden', '');
        if (onboarding) query.set('onboarding', '');
        if (token) {
          query.set('api', api.url);
          query.set('token', token);
        }
        if (syncEveryMs) query.set('syncEveryMs', String(syncEveryMs));
        if (lastRequestWaitMs) query.set('lastRequestWaitMs', String(lastRequestWaitMs));
        if (requestWaitMs) query.set('requestWaitMs', String(requestWaitMs));
        if (failingAfterMs) query.set('failingAfterMs', String(failingAfterMs));
        await page.goto(`/src/storage/harness/app.html?${query}`);
        await page.waitForFunction(() => 'app' in window);
        return appOf(page);
      },
    });
  },
});

export type Tabs = Fixtures['tabs'];

/** Keeps every tab from opening the database, by holding its lock, until the returned function lets them. */
export async function holdDatabase(page: Page, name: string) {
  await page.evaluate(
    (lock) =>
      new Promise<void>((held) => {
        void navigator.locks.request(lock, () => {
          held();
          return new Promise<void>((release) => Object.assign(window, { release }));
        });
      }),
    `${name}-database`,
  );
  return () => page.evaluate(() => (window as unknown as { release(): void }).release());
}

export { expect };

export const note = (title: string) => ({ title, content: `Written by a browser test: ${title}` });
