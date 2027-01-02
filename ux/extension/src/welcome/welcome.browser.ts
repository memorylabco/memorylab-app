import { expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { webAppUrl } from '../browser/addresses';
import { homeOf, pressIconOn, test as base, welcomeOf, welcomeTab, type Chrome } from '../browser/chrome';
import { startSignInServers } from '../browser/signInServers';

const article = 'https://site.example/article';
const extensionId = 'fcdfoignmdgecjkmhfbpknjdhfaaeghg';

const test = base.extend<{ servers: Awaited<ReturnType<typeof startSignInServers>> }>({
  extension: resolve(import.meta.dirname, '../../dist-browser/extension'),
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

// Playwright can't press the browser's own menu, so this stands in for the press, with the tab as Chrome shows it to the extension.
const pressMenuItem = ({ worker }: Chrome, page: string, selectionText: string) =>
  worker.evaluate(
    async ([page, selectionText]) => {
      const tab = (await chrome.tabs.query({})).find(({ url }) => url === page);
      if (!tab) throw new Error(`The extension sees no tab at ${page}`);
      (chrome.contextMenus.onClicked as any).dispatch({ menuItemId: 'save-selection', frameId: 0, selectionText }, tab);
    },
    [page, selectionText] as const,
  );

// Playwright can't see the side panel, so a tab shows its page, and the panel itself would save the selection too.
async function openPanel(browser: Chrome) {
  await browser.worker.evaluate(() => chrome.sidePanel.setOptions({ enabled: false }));
  const panel = await browser.context.newPage();
  await panel.goto(homeOf(browser));
  return panel;
}

test('installing opens the welcome tab, and its practice save shows a note with no request', async ({ openChrome, servers }) => {
  const browser = await openChrome();
  const welcome = await welcomeTab(browser);
  await welcome.getByRole('button', { name: 'Next' }).click();
  const panel = await openPanel(browser);

  await pressMenuItem(browser, welcomeOf(browser), 'Octopuses have three hearts');

  await expect(panel.getByRole('article', { name: 'Practice note' })).toBeVisible();
  await expect(welcome.getByText('Your note is in the panel beside this page')).toBeVisible();
  expect(servers.fromExtension).toEqual([]);
});

test('a selection saved signed out is kept while someone agrees and signs up, sends nothing until then, and is saved right after', async ({
  openChrome,
  servers,
}) => {
  const browser = await openChrome();
  await pressIconOn(browser, article);
  const panel = await openPanel(browser);
  await pressMenuItem(browser, article, 'the next best alternative');
  await expect(panel.getByText('the next best alternative')).toBeVisible();
  expect(servers.fromExtension).toEqual([]);

  const opened = browser.context.waitForEvent('page');
  await panel.getByRole('button', { name: 'Agree and sign up to start saving' }).click();
  const tab = await opened;
  await tab.waitForURL(`${webAppUrl}/auth?**`);
  await tab.getByRole('button', { name: 'Continue with Google' }).click();

  await expect(panel.getByRole('article', { name: 'Saved note' })).toBeVisible();
  expect(servers.fromExtension).toEqual(['POST /api/authenticate/exchange-token', 'POST /api/ai/selection-note', 'POST /api/sync/push']);
});
