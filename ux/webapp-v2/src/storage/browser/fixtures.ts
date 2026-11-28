import { test as base, expect, type Page } from '@playwright/test';

import type { CallArgs, CallResult, ReadName, WriteName } from '../calls';
import type { Harness } from '../harness/harness';
import type { TestAction } from '../protocol';

declare global {
  interface Window {
    harness: Harness;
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
    holder: () => page.evaluate(() => window.harness.storage.state().holder),
    holds: (timeout = 15_000) =>
      expect.poll(() => page.evaluate(() => window.harness.storage.state().holder), { timeout }).toBe(true),
    state: () => page.evaluate(() => window.harness.storage.state()),
    setVisible: (visible: boolean) => page.evaluate((state) => window.setVisibility(state), (visible ? 'visible' : 'hidden') as DocumentVisibilityState),
    test: (action: TestAction) => page.evaluate((action) => window.harness.storage.test(action), action) as Promise<Status>,
    close: () => page.close(),
  };
}

export type Status = { holder: boolean; vfs?: string; open: boolean; requestsIgnored: number };

type Fixtures = {
  /** Opens pages of the storage harness on one database of this test's own. */
  tabs: { open(options?: { hidden?: boolean; user?: string }): Promise<Tab>; name: string };
};

export const test = base.extend<Fixtures>({
  // WebKit keeps no origin private file system for a context without a profile on disk, as in Safari's private windows.
  context: async ({ baseURL, browserName, playwright }, use, testInfo) => {
    const context = await playwright[browserName].launchPersistentContext(testInfo.outputPath('profile'), { baseURL });
    await use(context);
    await context.close();
  },
  tabs: async ({ context }, use, testInfo) => {
    await context.addInitScript(fakeVisibility);
    // Playwright's WebKit keeps OPFS outside its profiles, so a database from an earlier run can still be there.
    const name = `test-${testInfo.testId}-${Date.now()}`;
    await use({
      name,
      async open({ hidden = false, user } = {}) {
        const page = await context.newPage();
        const query = new URLSearchParams({ db: name, ...(user ? { user } : {}) });
        if (hidden) query.set('hidden', '');
        await page.goto(`/src/storage/harness/harness.html?${query}`);
        await page.waitForFunction(() => 'harness' in window);
        return tabOf(page);
      },
    });
  },
});

export { expect };

export const note = (title: string) => ({ title, content: `Written by a browser test: ${title}` });
