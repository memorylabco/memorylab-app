import { expect } from '@playwright/test';
import { openPanels, pressIconOn, readableTabs, test } from './chrome';

const article = 'https://site.example/article';

test('the toolbar icon opens the side panel, with access to the tab it was pressed on', async ({ openChrome }) => {
  const browser = await openChrome();
  expect(await openPanels(browser)).toEqual([]);

  await pressIconOn(browser, article);

  await expect.poll(() => openPanels(browser)).toEqual(['/index.html']);
  expect(await readableTabs(browser)).toEqual([article]);
});

test("the icon still gives access to the tab where Chrome kept v1's setting", async ({ openChrome }) => {
  const before = await openChrome();
  await before.worker.evaluate(() => chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }));
  await before.context.close();

  const after = await openChrome();
  await pressIconOn(after, article);

  await expect.poll(() => openPanels(after)).toEqual(['/index.html']);
  expect(await readableTabs(after)).toEqual([article]);
});

test('the panel shows Home', async ({ openChrome }) => {
  const { context, id } = await openChrome();
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${id}/index.html`);

  await expect(panel.getByRole('banner')).toContainText('Memory Lab');
  await expect(panel.getByRole('link', { name: 'Revise' })).toHaveAttribute('href', 'https://memorylab.co/revision');
});

test('installing it shows no permission warning', async ({ openChrome }) => {
  const { context, id } = await openChrome();
  const page = await context.newPage();
  await page.goto(`chrome-extension://${id}/index.html`);

  const warnings = await page.evaluate(() =>
    chrome.management.getPermissionWarningsByManifest(JSON.stringify(chrome.runtime.getManifest())),
  );

  expect(warnings).toEqual([]);
});
