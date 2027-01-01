import type { Locator, Page } from '@playwright/test';

import { expect, test, type Tabs } from '../../storage/browser/fixtures';

const bar = (page: Page) => page.getByRole('banner');
const showSidebar = (page: Page) => bar(page).getByRole('button', { name: 'Show sidebar' });

async function openHome(tabs: Tabs, width: number) {
  const { page, holds } = await tabs.openApp('/');
  await holds();
  await expect(bar(page)).toBeVisible();
  await page.setViewportSize({ width, height: 720 });
  return page;
}

/** How far down the window the middle of each is. */
const middles = (...items: Locator[]) =>
  Promise.all(
    items.map(async (item) => {
      const box = (await item.boundingBox())!;
      return box.y + box.height / 2;
    }),
  );

test('the logo and the button that hides the sidebar are in line with the top bar, and so is the one that shows it', async ({ tabs }) => {
  const page = await openHome(tabs, 1280);
  const sidebar = page.getByRole('navigation', { name: 'Main' });
  const items = [bar(page).getByRole('button', { name: 'Open Study AI' }), bar(page).getByRole('link', { name: 'Profile and settings' })];
  const hide = sidebar.getByRole('button', { name: 'Hide sidebar' });
  await expect(hide).toBeVisible();
  const [line, ...rest] = await middles(...items, sidebar.getByRole('link', { name: 'Memory Lab' }), hide);
  expect(rest).toEqual([line, line, line]);

  await hide.click();

  await expect(showSidebar(page)).toBeVisible();
  expect(await middles(...items, showSidebar(page))).toEqual([line, line, line]);
});

test('the logo in the sidebar shown beside Study AI is in line with the button that showed it', async ({ tabs }) => {
  const page = await openHome(tabs, 1000);
  await bar(page).getByRole('button', { name: 'Open Study AI' }).click();
  const [line] = await middles(showSidebar(page));

  await showSidebar(page).click();

  const sidebar = page.getByRole('dialog', { name: 'Sidebar' });
  await expect(sidebar).toBeVisible();
  expect(await middles(sidebar.getByRole('link', { name: 'Memory Lab' }), sidebar.getByRole('button', { name: 'Hide sidebar' }))).toEqual([line, line]);
});
