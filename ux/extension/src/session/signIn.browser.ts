import { expect, type Page } from '@playwright/test';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { webAppUrl } from '../browser/addresses';
import { homeOf, test as base, type Chrome } from '../browser/chrome';
import { startSignInServers } from '../browser/signInServers';
import { makeDatabases } from '../test/makeDatabases';

const extension = resolve(import.meta.dirname, '../../dist-browser/extension');
const bridge = resolve(import.meta.dirname, '../../../webapp-v2/src/auth/__fixtures__/auth-bridge.js');

const extensionId = 'fcdfoignmdgecjkmhfbpknjdhfaaeghg';

const test = base.extend<{ servers: Awaited<ReturnType<typeof startSignInServers>> }>({
  extension,
  servers: [
    async ({}, use, testInfo) => {
      mkdirSync(testInfo.outputDir, { recursive: true });
      const servers = await startSignInServers(testInfo.outputDir, `chrome-extension://${extensionId}`, 'ada@example.com');
      await use(servers);
      await servers.close();
    },
    { auto: true },
  ],
});

async function openPanel(browser: Chrome) {
  const panel = await browser.context.newPage();
  await panel.goto(homeOf(browser));
  return panel;
}

async function pressSignUp({ context }: Chrome, panel: Page) {
  const opened = context.waitForEvent('page');
  await panel.getByRole('button', { name: 'Agree and sign up to start saving' }).click();
  const tab = await opened;
  await tab.waitForURL(`${webAppUrl}/auth?**`);
  return tab;
}

async function signInToWebApp({ context }: Chrome) {
  const page = await context.newPage();
  await page.goto(`${webAppUrl}/login`);
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await page.waitForURL(`${webAppUrl}/`);
  await page.close();
}

const isSignedIn = (panel: Page, email: string) => expect(panel.getByText(email)).toBeVisible();

test('signing up through Google signs the extension in, and survives restarting Chrome', async ({ openChrome, servers }) => {
  const browser = await openChrome();
  const panel = await openPanel(browser);
  // Chrome would otherwise show the last tab once the sign-in's closes.
  const last = browser.context.waitForEvent('page');
  await browser.worker.evaluate(() => chrome.tabs.create({ url: 'about:blank', active: false }));
  await last;

  const tab = await pressSignUp(browser, panel);
  await tab.getByRole('button', { name: 'Continue with Google' }).click();

  await expect(tab.getByRole('heading', { name: /signed in to the extension/ })).toBeVisible();
  await isSignedIn(panel, 'ada@example.com');
  await expect.poll(() => tab.isClosed()).toBe(true);
  const isShown = () => panel.evaluate(async () => (await chrome.tabs.getCurrent())?.active);
  await expect.poll(isShown).toBe(true);
  await browser.context.close();

  const reopened = await openChrome();
  await isSignedIn(await openPanel(reopened), 'ada@example.com');
  expect(servers.fromExtension).toEqual(['POST /api/authenticate/exchange-token']);
});

test('someone signed in to the web app is signed in by pressing Sign up alone, and signs out of the extension alone', async ({
  openChrome,
  servers,
}) => {
  const browser = await openChrome();
  await signInToWebApp(browser);
  const panel = await openPanel(browser);

  await pressSignUp(browser, panel);

  await isSignedIn(panel, 'ada@example.com');
  await panel.getByRole('button', { name: 'Sign out' }).click();
  await expect(panel.getByRole('button', { name: 'Agree and sign up to start saving' })).toBeVisible();
  expect(servers.fromExtension).toEqual(['POST /api/authenticate/exchange-token']);

  await pressSignUp(browser, panel);
  await isSignedIn(panel, 'ada@example.com');
});

test('someone offered an old guest\'s notes can sign in with another account than the web app\'s', async ({ openChrome, servers }) => {
  const left = JSON.parse(readFileSync(resolve(import.meta.dirname, '../v1Leftovers/fixtures/1.2.13.json'), 'utf8'));
  const browser = await openChrome();
  await browser.worker.evaluate(makeDatabases, left.databases);
  await browser.worker.evaluate((local) => chrome.storage.local.set(local), left.local);
  await signInToWebApp(browser);
  const panel = await openPanel(browser);
  await pressSignUp(browser, panel);
  await expect(panel.getByRole('region', { name: /from the old Memory Lab$/ })).toContainText('ada@example.com');

  const opened = browser.context.waitForEvent('page');
  await panel.getByRole('button', { name: 'Sign in with another account' }).click();

  await expect((await opened).getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Agree and sign up to start saving' })).toBeVisible();
  expect(servers.fromExtension).toEqual(['POST /api/authenticate/exchange-token']);
});

test('the web app opened from the sign-in tab stays open', async ({ openChrome }) => {
  const browser = await openChrome();
  const tab = await pressSignUp(browser, await openPanel(browser));
  await tab.getByRole('button', { name: 'Continue with Google' }).click();

  await tab.getByRole('link', { name: 'Open Memory Lab on the web' }).click();
  await tab.waitForURL((url) => url.pathname !== '/auth');
  // Longer than the extension waits before it closes the tab.
  await new Promise((resolve) => setTimeout(resolve, 3000));

  expect(tab.isClosed()).toBe(false);
});

test('only the sign-in page can reach the extension', async ({ openChrome }) => {
  const { context } = await openChrome();
  const page = await context.newPage();
  const canSend = () => page.evaluate(() => typeof (globalThis as { chrome?: typeof chrome }).chrome?.runtime?.sendMessage);

  await page.goto('https://site.example/auth');
  expect(await canSend()).toBe('undefined');
  await page.goto(`${webAppUrl}/login`);
  expect(await canSend()).toBe('undefined');
  await page.goto(`${webAppUrl}/auth`);
  expect(await canSend()).toBe('function');

  const reply = await page.evaluate(
    (id) => chrome.runtime.sendMessage(id, { type: 'SIGN_IN', state: crypto.randomUUID(), token: 'a.b.c' }),
    extensionId,
  );
  expect(reply).toEqual({ signedIn: false });
});

test.describe('extension 1.2.13', () => {
  // The extension on the Web Store today, as far as this page sees it: its content script, and a worker that hears from it.
  test.use({
    extension: async ({}, use, testInfo) => {
      const folder = testInfo.outputPath('extension-1.2.13');
      mkdirSync(folder, { recursive: true });
      cpSync(bridge, `${folder}/auth-bridge.js`);
      writeFileSync(`${folder}/background.js`, 'self.heard = []; chrome.runtime.onMessage.addListener((message) => void self.heard.push(message));');
      writeFileSync(
        `${folder}/manifest.json`,
        JSON.stringify({
          manifest_version: 3,
          name: 'memorylab.co',
          version: '1.2.13',
          background: { service_worker: 'background.js', type: 'module' },
          content_scripts: [{ matches: [`${webAppUrl}/*`], js: ['auth-bridge.js'] }],
        }),
      );
      await use(folder);
    },
  });

  test('still gets its sign-in from the same page', async ({ openChrome }) => {
    const browser = await openChrome();
      const page = await browser.context.newPage();
    await page.goto(`${webAppUrl}/auth?extensionAuth=true&provider=google`);
    await page.getByRole('button', { name: 'Continue with Google' }).click();

    await expect(page.getByRole('heading', { name: /signed in to the extension/ })).toBeVisible();
    const heard = () => browser.worker.evaluate(() => (self as unknown as { heard: { type: string; token?: string }[] }).heard);
    await expect.poll(heard).toEqual([{ type: 'AUTH_SUCCESS', token: expect.stringMatching(/^ey/) }]);
  });
});
