import { expect } from '@playwright/test';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { homeOf, openPanels, pressIconOn, readableTabs, test } from './chrome';

const article = 'https://site.example/article';

test('the toolbar icon opens the side panel, with access to the tab it was pressed on', async ({ openChrome }) => {
  const browser = await openChrome();
  expect(await openPanels(browser)).toEqual([]);

  await pressIconOn(browser, article);

  await expect.poll(() => openPanels(browser)).toEqual([homeOf(browser)]);
  expect(await readableTabs(browser)).toEqual([article]);
});

test("the icon still gives access to the tab where Chrome kept v1's setting", async ({ openChrome }) => {
  const before = await openChrome();
  await before.worker.evaluate(() => chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }));
  await before.context.close();

  const after = await openChrome();
  await pressIconOn(after, article);

  await expect.poll(() => openPanels(after)).toEqual([homeOf(after)]);
  expect(await readableTabs(after)).toEqual([article]);
});

test('the panel opens signed out', async ({ openChrome }) => {
  const browser = await openChrome();
  const panel = await browser.context.newPage();
  await panel.goto(homeOf(browser));

  await expect(panel.getByRole('banner')).toContainText('Memory Lab');
  await expect(panel.getByRole('button', { name: 'Agree and sign up to start saving' })).toBeVisible();
});

test('installing it shows no permission warning', async ({ openChrome }) => {
  const browser = await openChrome();
  const page = await browser.context.newPage();
  await page.goto(homeOf(browser));

  const warnings = await page.evaluate(() =>
    chrome.management.getPermissionWarningsByManifest(JSON.stringify(chrome.runtime.getManifest())),
  );

  expect(warnings).toEqual([]);
});

test.describe('replacing 1.2.13 while Chrome is closed', () => {
  const v2 = resolve(import.meta.dirname, '../../dist-browser/extension');
  const installed = (testInfo: { outputPath: (name: string) => string }) => testInfo.outputPath('installed');

  // 1.2.13 as far as Chrome keeps it between two starts: its worker's name, its menu item and its icon.
  test.use({
    extension: async ({}, use, testInfo) => {
      const folder = installed(testInfo);
      mkdirSync(folder, { recursive: true });
      writeFileSync(
        `${folder}/background.js`,
        `chrome.runtime.onInstalled.addListener(() => {
          chrome.contextMenus.create({ id: 'addToNotes', title: 'Save to MemoryLab', contexts: ['selection'] });
          chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
        });`,
      );
      writeFileSync(`${folder}/index.html`, '1.2.13');
      writeFileSync(
        `${folder}/manifest.json`,
        JSON.stringify({
          manifest_version: 3,
          name: 'memorylab.co',
          version: '1.2.13',
          // The same key gives both the same ID.
          key: JSON.parse(readFileSync(`${v2}/manifest.json`, 'utf8')).key,
          permissions: ['sidePanel', 'contextMenus', 'storage', 'activeTab', 'scripting'],
          action: {},
          side_panel: { default_path: 'index.html' },
          background: { service_worker: 'background.js', type: 'module' },
        }),
      );
      await use(folder);
    },
  });

  test("leaves only v2's worker, menu item and icon, from the first start", async ({ openChrome }, testInfo) => {
    const before = await openChrome();
    const has = ({ worker }: typeof before, item: string) =>
      worker.evaluate((item) => chrome.contextMenus.update(item, {}).then(() => true, () => false), item);
    await expect.poll(() => has(before, 'addToNotes')).toBe(true);
    await before.context.close();
    rmSync(installed(testInfo), { recursive: true });
    cpSync(v2, installed(testInfo), { recursive: true });

    const after = await openChrome({ updated: true });

    await expect.poll(() => has(after, 'save-selection')).toBe(true);
    expect(await has(after, 'addToNotes')).toBe(false);
    await pressIconOn(after, article);
    await expect.poll(() => openPanels(after)).toEqual([homeOf(after)]);
    expect(await readableTabs(after)).toEqual([article]);
  });
});
