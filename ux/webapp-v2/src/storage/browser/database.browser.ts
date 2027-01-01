import type { Page } from '@playwright/test';

import { expect, note, test, type Tabs } from './fixtures';
import type { TestAction } from '../protocol';

test('serves v2 without cross-origin isolation', async ({ page }) => {
  const response = await page.goto('/');

  expect(response?.headers()['cross-origin-opener-policy']).toBe('same-origin-allow-popups');
  expect(response?.headers()['cross-origin-embedder-policy']).toBeUndefined();
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(false);
});

test('opens the database on the origin private file system and stores what a tab writes', async ({ tabs }) => {
  const tab = await tabs.open();

  const created = await tab.write('createNote', 'alice', 'n1', note('One'));

  expect(await tab.read('getDocument', 'alice', 'n1')).toEqual(created);
  expect((await tab.test('status')).vfs).toBe('opfs-sahpool');
  expect(await tab.page.evaluate(() => crossOriginIsolated)).toBe(false);
});

test('keeps what a tab wrote across a reload', async ({ tabs }) => {
  const tab = await tabs.open();
  await tab.write('createNote', 'alice', 'kept', note('Kept'));

  await tab.page.reload();
  await tab.page.waitForFunction(() => 'harness' in window);

  expect(await tab.read('getDocument', 'alice', 'kept')).toMatchObject({ id: 'kept', title: 'Kept' });
});

/** Leaves the database's pool with one file, as a page left while the pool's files were being made does. */
async function leaveShortPool(page: Page, name: string) {
  await page.goto(`/src/storage/harness/harness.html?db=${name}-setup`);
  // The pool's files sit in its directory's .opaque folder, and one made but never written to is empty.
  await page.evaluate(async (name) => {
    const root = await navigator.storage.getDirectory();
    const pool = await (await root.getDirectoryHandle(`.${name}`, { create: true })).getDirectoryHandle('.opaque', { create: true });
    await pool.getFileHandle('cut-off', { create: true });
  }, name);
}

test('opens a database whose pool a page left with too few files, as one left while making them does', async ({ page, tabs }) => {
  await leaveShortPool(page, tabs.name);
  const tab = await tabs.open();

  const created = await tab.write('createNote', 'alice', 'n1', note('One'));

  expect(await tab.read('getDocument', 'alice', 'n1')).toEqual(created);
});

/** Keeps every tab from opening the database, by holding its lock, until the returned function lets them. */
async function holdDatabase(page: Page, name: string) {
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

test("a tab that fails to make its pool's missing files as another takes the database lets that one open it", async ({ page, tabs }) => {
  await leaveShortPool(page, tabs.name);
  const release = await holdDatabase(page, tabs.name);
  const out = await tabs.open({ hidden: true });
  await expect(out.lasting).toHaveText('true');
  await out.test('holdFiles');
  await release();
  await expect.poll(async () => (await out.test('status')).filesHeld).toBeGreaterThan(0);
  const shown = await tabs.open();
  await shown.holds();
  await expect.poll(() => out.holder()).toBe(false);

  await out.test('refuseFiles');
  const created = await shown.write('createNote', 'alice', 'n1', note('One'));

  expect(await shown.read('getDocument', 'alice', 'n1')).toEqual(created);
});

/** A tab whose browser misbehaves as `action` says from before the tab opens the database. */
async function openWith(action: TestAction, page: Page, tabs: Tabs) {
  await page.goto(`/src/storage/harness/harness.html?db=${tabs.name}-setup`);
  const release = await holdDatabase(page, tabs.name);
  const tab = await tabs.open({ hidden: true });
  await expect(tab.lasting).toHaveText('true');
  await tab.test(action);
  await release();
  return tab;
}

test('a new database opens within seconds on a slow disk', async ({ page, tabs }) => {
  const tab = await openWith('slowDisk', page, tabs);

  await expect(tab.notes).toHaveText('0', { timeout: 8000 });
});

test('opens the database though the browser never says it has compiled SQLite', async ({ page, tabs }) => {
  const tab = await openWith('loseCompiling', page, tabs);

  await expect(tab.notes).toHaveText('0');
});

test('reports a write that fails', async ({ tabs }) => {
  const tab = await tabs.open();

  await expect(tab.write('updateDocument', 'alice', 'missing', { title: 'Nothing' })).rejects.toThrow(/No document missing/);
});

test('reports lasting storage where the browser keeps it', async ({ tabs }) => {
  const tab = await tabs.open();

  await expect(tab.lasting).toHaveText('true');
});

test('reports no lasting storage where the browser keeps none, and fails each call', async ({ baseURL, browserName, playwright }) => {
  test.skip(browserName === 'chromium', "Chromium's incognito keeps the origin private file system in memory, and says nothing");
  // A WebKit context without a profile on disk is what Safari's private windows run in.
  const browser =
    browserName === 'firefox'
      ? await playwright.firefox.launch({ firefoxUserPrefs: { 'browser.privatebrowsing.autostart': true } })
      : await playwright.webkit.launch();
  const page = await (await browser.newContext({ baseURL })).newPage();
  await page.goto('/src/storage/harness/harness.html?db=private');

  await expect(page.getByTestId('lasting')).toHaveText('false');
  await expect(page.evaluate(() => window.harness.storage.read('allNotes', 'alice'))).rejects.toThrow(/no lasting storage/);
  await browser.close();
});

for (const agreed of [true, false]) {
  test(`reports that the browser ${agreed ? 'agreed' : 'declined'} to keep its storage`, async ({ context, tabs }) => {
    // Chrome decides silently and Firefox asks the user, so the test gives the browser's answer itself.
    await context.addInitScript((agreed) => {
      navigator.storage.persist = () => Promise.resolve(agreed);
    }, agreed);
    const tab = await tabs.open();

    await expect.poll(async () => (await tab.state()).persisted).toBe(agreed);
  });
}
