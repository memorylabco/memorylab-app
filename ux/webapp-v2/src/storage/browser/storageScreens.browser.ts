import type { BrowserContext, Page } from '@playwright/test';

import { expect, test, type AppTab, type Tabs } from './fixtures';

const verbs = { title: 'Verbs', content: 'ser', tags: [], topicId: null };
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const gettingNotes = (page: Page) => page.getByRole('heading', { name: 'Getting your notes' });
const app = (page: Page) => page.getByRole('navigation', { name: 'Main' });
const count = (page: Page) => page.getByRole('status');
// All 1,200 notes take Firefox up to 3.5 s on CI's slower machines.
const arrived = { timeout: 15_000 };

/** Records whether the first-sync screen ever showed in each page loaded from now on, from before its first paint. */
function watchFirstSync(context: BrowserContext) {
  return context.addInitScript(() => {
    const seen = { ever: false };
    Object.assign(window, { firstSyncSeen: seen });
    new MutationObserver(() => {
      if (document.body?.textContent?.includes('Getting your notes')) seen.ever = true;
    }).observe(document, { childList: true, subtree: true, characterData: true });
  });
}

const firstSyncSeen = (page: Page) => page.evaluate(() => (window as unknown as { firstSyncSeen: { ever: boolean } }).firstSyncSeen.ever);

async function reload(tab: AppTab) {
  await tab.page.reload();
  await tab.page.waitForFunction(() => 'app' in window);
}

test.describe('the first sync in this browser', () => {
  test.beforeEach(({ api }) => {
    api.accept('token-a', 'token-b', 'token-c');
    for (let n = 1; n <= 1200; n++) api.server.save({ id: `n${n}`, title: `Note ${n}` });
    api.step();
    // Lets through the first sync's question of whether the account is new.
    api.allow();
  });

  test('shows the items as they arrive, keeps its count through a reload, and opens the app once all have arrived', async ({
    api,
    tabs,
  }) => {
    const a = await tabs.openApp('/notes', { token: 'token-a' });
    await expect(gettingNotes(a.page)).toBeVisible();
    await expect(count(a.page)).toHaveText('0 items so far');

    api.allow();
    await expect(count(a.page)).toHaveText('500 items so far');
    await expect(app(a.page)).toBeHidden();

    await reload(a);
    await expect(gettingNotes(a.page)).toBeVisible();
    await expect(count(a.page)).toHaveText('500 items so far');
    await expect(app(a.page)).toBeHidden();

    api.flow();

    await expect(app(a.page)).toBeVisible(arrived);
    await expect(gettingNotes(a.page)).toBeHidden();
    expect(await a.path()).toBe('/notes');
  });

  test('shows in a second tab opened meanwhile, with the same count, and both tabs open the app once it finishes', async ({
    api,
    tabs,
  }) => {
    const a = await tabs.openApp('/', { token: 'token-a' });
    await a.holds();
    api.allow();
    await expect(count(a.page)).toHaveText('500 items so far');

    const b = await tabs.openApp('/', { hidden: true, token: 'token-b' });
    await expect(gettingNotes(b.page)).toBeVisible();
    await expect(count(b.page)).toHaveText('500 items so far');

    api.allow();
    await expect(count(a.page)).toHaveText('1,000 items so far');
    await expect(count(b.page)).toHaveText('1,000 items so far');

    api.flow();

    await expect(app(a.page)).toBeVisible(arrived);
    await expect(app(b.page)).toBeVisible(arrived);
  });

  test('once finished, never shows again in this browser: not on reload, nor in a new tab', async ({ api, context, tabs }) => {
    const a = await tabs.openApp('/', { token: 'token-a' });
    api.flow();
    await expect(app(a.page)).toBeVisible(arrived);

    await watchFirstSync(context);
    await reload(a);
    await expect(app(a.page)).toBeVisible();
    expect(await firstSyncSeen(a.page)).toBe(false);

    await a.close();
    const c = await tabs.openApp('/', { token: 'token-c' });
    await expect(app(c.page)).toBeVisible();
    expect(await firstSyncSeen(c.page)).toBe(false);
  });

  test('offline, waits for a connection with what has arrived so far, and carries on once back online', async ({ api, context, tabs }) => {
    const a = await tabs.openApp('/', { token: 'token-a' });
    api.allow();
    await expect(count(a.page)).toHaveText('500 items so far');

    await context.setOffline(true);

    await expect(a.page.getByRole('heading', { name: 'Waiting for a connection' })).toBeVisible();
    await expect(count(a.page)).toHaveText('500 items so far');

    await context.setOffline(false);
    await expect(gettingNotes(a.page)).toBeVisible();
    api.flow();

    await expect(app(a.page)).toBeVisible(arrived);
  });
});

test.describe('signing out', () => {
  test.beforeEach(({ api }) => api.accept('token-a'));

  /** A tab signed in as alice, on the screen the profile button opens. */
  async function signedIn(tabs: Tabs) {
    const a = await tabs.openApp('/', { token: 'token-a' });
    await a.page.getByRole('link', { name: 'Profile and settings' }).click();
    await expect(a.page.getByRole('button', { name: 'Sign out' })).toBeVisible();
    return a;
  }

  test('with every edit sent, signs out at once, without a warning', async ({ api, tabs }) => {
    const a = await signedIn(tabs);
    await a.write('createNote', 'alice', 'n1', verbs);
    await expect.poll(() => api.server.get('n1')?.title).toBe('Verbs');
    await expect.poll(() => a.unsent()).toBe(0);

    await a.page.getByRole('button', { name: 'Sign out' }).click();

    await expect.poll(() => a.path()).toBe('/login');
    await expect(a.page.getByRole('alertdialog')).toBeHidden();
    expect(await a.read('allNotes', 'alice')).toEqual([]);
  });

  test('offline with an edit unsent, “Wait for a connection” signs out once the edit reaches the server', async ({ api, context, tabs }) => {
    const a = await signedIn(tabs);
    api.offline = true;
    await context.setOffline(true);
    await a.write('createNote', 'alice', 'n1', verbs);
    await expect.poll(() => a.unsent()).toBe(1);

    await a.page.getByRole('button', { name: 'Sign out' }).click();
    const warning = a.page.getByRole('alertdialog');
    await expect(warning.getByRole('heading', { name: '1 edit hasn’t reached your account' })).toBeVisible();
    await warning.getByRole('button', { name: 'Wait for a connection' }).click();
    await expect(warning.getByRole('heading', { name: 'Waiting for a connection…' })).toBeVisible();
    await wait(1000);
    expect(await a.path()).toBe('/settings');

    api.offline = false;
    await context.setOffline(false);

    await expect.poll(() => a.path()).toBe('/login');
    expect(api.server.get('n1')?.title).toBe('Verbs');
    expect(await a.read('allNotes', 'alice')).toEqual([]);
  });

  test('“Stay signed in” while waiting keeps the user signed in once the edit is sent', async ({ api, context, tabs }) => {
    const a = await signedIn(tabs);
    api.offline = true;
    await context.setOffline(true);
    await a.write('createNote', 'alice', 'n1', verbs);
    await expect.poll(() => a.unsent()).toBe(1);
    await a.page.getByRole('button', { name: 'Sign out' }).click();
    const warning = a.page.getByRole('alertdialog');
    await warning.getByRole('button', { name: 'Wait for a connection' }).click();

    await warning.getByRole('button', { name: 'Stay signed in' }).click();
    await warning.getByRole('button', { name: 'Cancel' }).click();
    api.offline = false;
    await context.setOffline(false);

    await expect.poll(() => api.server.get('n1')?.title).toBe('Verbs');
    await wait(1000);
    expect(await a.path()).toBe('/settings');
    expect(await a.read('allNotes', 'alice')).toHaveLength(1);
  });

  test('“Sign out anyway” deletes the unsent edit and signs out', async ({ api, tabs }) => {
    const a = await signedIn(tabs);
    api.offline = true;
    await a.write('createNote', 'alice', 'n1', verbs);
    await expect.poll(() => a.unsent()).toBe(1);

    await a.page.getByRole('button', { name: 'Sign out' }).click();
    await a.page.getByRole('alertdialog').getByRole('button', { name: 'Sign out anyway' }).click();

    await expect.poll(() => a.path()).toBe('/login');
    expect(await a.read('allNotes', 'alice')).toEqual([]);
    expect(api.server.get('n1')).toBeUndefined();
  });
});

test.describe('no lasting storage', () => {
  const warning = 'This browser isn’t keeping your notes, so Memory Lab may not work properly.';

  test('a private window shows the banner over the app, and still lets the user sign out', async ({ baseURL, browserName, playwright }) => {
    test.skip(browserName === 'chromium', "Chromium's incognito keeps the origin private file system in memory, and says nothing");
    // A WebKit context without a profile on disk is what Safari's private windows run in.
    const browser =
      browserName === 'firefox'
        ? await playwright.firefox.launch({ firefoxUserPrefs: { 'browser.privatebrowsing.autostart': true } })
        : await playwright.webkit.launch();
    const page = await (await browser.newContext({ baseURL })).newPage();

    const opened = { '/': app, '/notes': app, '/settings': (on: Page) => on.getByRole('dialog', { name: 'Settings' }) };
    for (const [path, screen] of Object.entries(opened)) {
      await page.goto(`/src/storage/harness/app.html?db=private&path=${encodeURIComponent(path)}`);
      await expect(screen(page)).toBeVisible();
      await expect(page.getByText(warning)).toBeVisible();
    }

    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect.poll(() => page.evaluate(() => window.app.path())).toBe('/login');
    await browser.close();
  });

  test('the banner stays clear of the sidebar, in a wide window, a narrow one and a phone-sized one, with its text inside it, and of Study AI', async ({ baseURL, browserName, playwright }) => {
    test.skip(browserName === 'chromium', "Chromium's incognito keeps the origin private file system in memory, and says nothing");
    const browser =
      browserName === 'firefox'
        ? await playwright.firefox.launch({ firefoxUserPrefs: { 'browser.privatebrowsing.autostart': true } })
        : await playwright.webkit.launch();
    const page = await (await browser.newContext({ baseURL })).newPage();
    await page.goto('/src/storage/harness/app.html?db=private&path=/');
    const banner = page.getByRole('alert').filter({ hasText: warning });

    for (const width of [1440, 600, 375]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(banner).toBeVisible();
      const sidebar = (await app(page).boundingBox())!;
      const box = (await banner.boundingBox())!;
      expect(box.x, `${width}px`).toBeGreaterThanOrEqual(sidebar.x + sidebar.width);
      expect(box.x + box.width, `${width}px`).toBeLessThanOrEqual(width);
      // Text wider than its box spills out of it, so each line's right edge must stay inside.
      const textRight = await banner.evaluate((element) =>
        Math.max(...[...element.querySelectorAll('strong, span > span')].map((text) => text.getBoundingClientRect().right)),
      );
      expect(textRight, `${width}px`).toBeLessThanOrEqual(box.x + box.width);
    }

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole('button', { name: 'Open Study AI' }).click();
    const panel = (await page.getByRole('complementary', { name: 'Study AI' }).boundingBox())!;
    const box = (await banner.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(panel.x);
    await browser.close();
  });

  test('a normal window shows no banner', async ({ tabs }) => {
    const a = await tabs.openApp('/');
    await expect(app(a.page)).toBeVisible();
    await wait(500);
    await expect(a.page.getByText(warning)).toBeHidden();
  });
});
