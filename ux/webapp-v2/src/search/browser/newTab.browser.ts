import type { BrowserContext, Page } from '@playwright/test';

import { expect, test } from '../../storage/browser/fixtures';

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Search' });
const field = (page: Page) => dialog(page).getByRole('combobox', { name: 'Search notes, decks and pages' });

// The emulated device decides whether the app takes ⌘ or Ctrl, and its Search button says which.
async function shortcutKey(page: Page) {
  const hint = await page.getByRole('button', { name: /^Search/ }).first().textContent();
  return hint?.includes('⌘') ? 'Meta' : 'Control';
}

// A new tab gets a page of its own rather than the app, which would open a second database.
async function nextTab(context: BrowserContext, open: () => Promise<void>) {
  const opened = context.waitForEvent('page', { timeout: 10_000 });
  await open();
  const page = await opened;
  await page.waitForLoadState('domcontentloaded');
  const url = new URL(page.url());
  await page.close();
  return url.pathname;
}

test('opens a search result in a new tab by Cmd+Enter, a middle-click or a Cmd-click, leaving this tab and its search as they were', async ({
  tabs,
  context,
  browserName,
}) => {
  await context.route(/\/(notes|decks|pages)\/[^/]+$/, (route) => route.fulfill({ contentType: 'text/html', body: '<title>Opened</title>' }));
  const tab = await tabs.openApp('/notes');
  const { page } = tab;
  await tab.holds();
  await tab.write('createNote', 'alice', 'n1', { title: 'Mitochondria', content: 'Cristae.', tags: [], topicId: null });
  await tab.write('createNote', 'alice', 'n2', { title: 'Mitosis', content: 'Prophase.', tags: [], topicId: null });
  const key = await shortcutKey(page);
  const appUrl = page.url();

  await page.keyboard.press(`${key}+k`);
  await expect(field(page)).toBeFocused();
  await page.keyboard.type('mito');
  await expect(field(page)).toHaveValue('mito');
  await expect(dialog(page).getByRole('option', { name: /^Mito/ })).toHaveCount(2);
  await page.keyboard.press('ArrowDown');
  const highlighted = dialog(page).locator('[role="option"][data-highlighted]');
  const second = (await highlighted.getAttribute('href'))!;

  expect(await nextTab(context, () => page.keyboard.press(`${key}+Enter`))).toBe(second);
  // Playwright's WebKit follows a middle-clicked link in the same tab, where Safari opens a new one.
  if (browserName !== 'webkit') expect(await nextTab(context, () => highlighted.click({ button: 'middle' }))).toBe(second);
  const first = dialog(page).getByRole('option').first();
  const firstPath = (await first.getAttribute('href'))!;
  expect(await nextTab(context, () => first.click({ modifiers: ['ControlOrMeta'] }))).toBe(firstPath);

  await expect(dialog(page)).toBeVisible();
  await expect(field(page)).toHaveValue('mito');
  await expect(field(page)).toBeFocused();
  expect(await tab.path()).toBe('/notes');
  expect(page.url()).toBe(appUrl);

  await first.click();
  await expect(dialog(page)).toBeHidden();
  await expect.poll(() => tab.path()).toBe(firstPath);
  expect(page.url()).toBe(appUrl);
});

test('keeps the results out of the tab order, so Tab leaves Cmd+Enter opening a new tab', async ({ tabs, context }) => {
  await context.route(/\/(notes|decks|pages)\/[^/]+$/, (route) => route.fulfill({ contentType: 'text/html', body: '<title>Opened</title>' }));
  const tab = await tabs.openApp('/notes');
  const { page } = tab;
  await tab.holds();
  for (const [id, title] of [['n1', 'Mitochondria'], ['n2', 'Mitosis'], ['n3', 'Mitotic spindle']]) {
    await tab.write('createNote', 'alice', id!, { title: title!, content: '', tags: [], topicId: null });
  }
  const key = await shortcutKey(page);
  await page.keyboard.press(`${key}+k`);
  await expect(field(page)).toBeFocused();
  await page.keyboard.type('mito');
  await expect(field(page)).toHaveValue('mito');
  await expect(dialog(page).getByRole('option', { name: /^Mito/ })).toHaveCount(3);

  await page.keyboard.press('Tab');
  await expect(dialog(page).locator('[role="option"]:focus')).toHaveCount(0);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  const highlighted = dialog(page).locator('[role="option"][data-highlighted]');
  const third = (await highlighted.getAttribute('href'))!;

  expect(await nextTab(context, () => page.keyboard.press(`${key}+Enter`))).toBe(third);
  await expect(dialog(page)).toBeVisible();
  expect(await tab.path()).toBe('/notes');
});
