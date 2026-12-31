import type { Locator } from '@playwright/test';

import { expect, test, type AppTab, type Tabs } from '../../storage/browser/fixtures';

const text = 'The inner membrane folds into cristae, which hold the electron transport chain that makes most of a cell’s ATP.';

const width = async (element: Locator) => Math.round((await element.boundingBox())!.width);
const main = (tab: AppTab) => tab.page.getByRole('main');
const panel = (tab: AppTab) => tab.page.getByRole('complementary', { name: 'Study AI' });

async function openStudyAi(tabs: Tabs, path: string) {
  const tab = await tabs.openApp(path);
  await tab.page.setViewportSize({ width: 1280, height: 800 });
  await tab.holds();
  await tab.write('createNote', 'alice', 'mito', { title: 'Mitochondria', content: text, tags: [], topicId: null });
  await tab.write('createDocument', { id: 'lecture', userId: 'alice', contentType: 'page', title: 'Cell respiration', content: text, parentId: null });
  await tab.write('createDocument', { id: 'biology', userId: 'alice', contentType: 'deck', title: 'Cell biology' });
  await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
  await expect(panel(tab).getByRole('button', { name: 'New thread', exact: true })).toBeVisible();
  return tab;
}

/** Whether the page scrolls sideways, or the panel's right or bottom edge is more than its 1 px border outside the window. */
const cut = (tab: AppTab) =>
  panel(tab).evaluate((element) => {
    const { right, bottom } = element.getBoundingClientRect();
    return document.documentElement.scrollWidth > innerWidth || right > innerWidth + 1 || bottom > innerHeight + 1;
  });

for (const [screen, path, body, heading] of [
  ['note', '/notes/mito', 'Note', 'Title'],
  ['page', '/pages/lecture', 'Page', 'Page title'],
] as const) {
  test(`a ${screen} and Study AI beside it can both be read from 800 px wide`, async ({ tabs }) => {
    const tab = await openStudyAi(tabs, path);
    const editor = tab.page.getByRole('textbox', { name: body, exact: true });
    const title = tab.page.getByRole('textbox', { name: heading, exact: true });
    await expect(editor).toContainText('The inner membrane');

    for (const window of [1279, 1024, 963, 900, 800]) {
      await tab.page.setViewportSize({ width: window, height: 800 });
      // About 40 characters a line.
      await expect.poll(() => width(editor), { message: `the text at ${window} px` }).toBeGreaterThanOrEqual(340);
      expect(await width(panel(tab)), `the panel at ${window} px`).toBeGreaterThanOrEqual(338);
      expect(await title.evaluate((input) => input.scrollWidth <= input.clientWidth), `the whole title shows at ${window} px`).toBe(true);
      expect(await cut(tab), `something is cut off at ${window} px`).toBe(false);
    }
  });
}

test('every screen keeps more than half of an 800 px window beside Study AI', async ({ tabs }) => {
  const tab = await openStudyAi(tabs, '/');
  await tab.page.setViewportSize({ width: 800, height: 800 });
  const follow = async (link: string) => {
    await tab.page.getByRole('button', { name: 'Show sidebar' }).click();
    await tab.page.getByRole('dialog', { name: 'Sidebar' }).getByRole('link', { name: link }).click();
    await expect(tab.page.getByRole('dialog', { name: 'Sidebar' })).toHaveCount(0);
  };

  for (const link of ['Home', 'All notes', 'Connections', 'Archive', 'New note', 'Cell biology', 'Cell respiration']) {
    await follow(link);
    expect(await width(main(tab)), link).toBeGreaterThan(400);
    expect(await cut(tab), `something is cut off on ${link}`).toBe(false);
  }
});

test('from 1280 px wide the sidebar, the screen and a 400 px panel stand side by side', async ({ tabs }) => {
  const tab = await openStudyAi(tabs, '/notes/mito');

  await expect(tab.page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  // The panel's border is outside it.
  expect(await width(panel(tab))).toBe(399);
  expect(await width(main(tab))).toBe(624);
});
