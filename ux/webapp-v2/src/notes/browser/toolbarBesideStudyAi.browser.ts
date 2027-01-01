import type { Page } from '@playwright/test';

import { expect, test, type Tabs } from '../../storage/browser/fixtures';

const all = ['Bold', 'Italic', 'Heading', 'Bulleted list', 'Numbered list', 'Code', 'Insert table', 'Link a note', 'Ask AI'];

async function open(tabs: Tabs, path: string) {
  const seed = await tabs.openApp('/');
  await seed.holds();
  await seed.write('createNote', 'alice', 'n1', { title: 'Mitochondria', content: 'The powerhouse of the cell.', tags: [], topicId: null });
  await seed.write('createDocument', { id: 'p1', userId: 'alice', contentType: 'page', title: 'Biology', content: 'Cells.' });
  await seed.close();
  const { page } = await tabs.openApp(path);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(text(page)).not.toBeEmpty();
  return page;
}

const text = (page: Page) => page.getByRole('textbox', { name: /^(Note|Page)$/ });
const toolbar = (page: Page) => page.getByRole('toolbar', { name: 'Formatting' });
const panel = (page: Page) => page.getByRole('complementary', { name: 'Study AI' });

async function openStudyAi(page: Page) {
  await page.getByRole('button', { name: 'Open Study AI' }).click();
  await expect(panel(page).getByRole('button', { name: 'Start a new thread' })).toBeVisible();
}

const textTop = (page: Page) => text(page).evaluate((element) => Math.round(element.getBoundingClientRect().top));

const shown = (page: Page) =>
  toolbar(page)
    .getByRole('button')
    .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')));

for (const sidebar of ['showing', 'hidden'] as const) {
  test(`opening Study AI moves a note neither down nor up, with the sidebar ${sidebar}`, async ({ tabs }) => {
    const page = await open(tabs, '/notes/n1');
    if (sidebar === 'hidden') await page.getByRole('button', { name: 'Hide sidebar' }).click();
    await page.setViewportSize({ width: 1440, height: 800 });
    const top = await textTop(page);
    const staysPut = async (studyAi: string) => {
      for (let width = 1440; width >= 1000; width -= 20) {
        await page.setViewportSize({ width, height: 800 });
        await expect.poll(async () => [await page.evaluate(() => window.innerWidth), await textTop(page)], `${width} px, Study AI ${studyAi}`).toEqual([width, top]);
      }
    };

    await staysPut('closed');
    await openStudyAi(page);
    await staysPut('open');
  });
}

test('a note is in the same place in the wider font Linux shows it in until its own has loaded', async ({ tabs }) => {
  const page = await open(tabs, '/notes/n1');
  await expect(page.getByRole('button', { name: 'Note options' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const top = await textTop(page);

  // Verdana is as wide, where there is no DejaVu Sans.
  await page.addStyleTag({ content: ":root { --font-body: 'DejaVu Sans', Verdana; }" });

  expect(await textTop(page)).toBe(top);
});

test('every formatting button is in the toolbar or its menu beside Study AI, and in the toolbar without it', async ({ tabs }) => {
  const page = await open(tabs, '/notes/n1');
  await expect.poll(() => shown(page)).toEqual(all);

  await openStudyAi(page);

  await expect.poll(() => shown(page)).toContain('More formatting');
  const beside = await shown(page);
  await toolbar(page).getByRole('button', { name: 'More formatting' }).click();
  await expect(page.getByRole('menu')).toBeVisible();
  const inMenu = await page.getByRole('menu').locator('[role^="menuitem"]').allInnerTexts();
  expect([...beside.filter((name) => name !== 'More formatting'), ...inMenu].sort()).toEqual([...all].sort());
});

test('a page beside Study AI and the Edit note panel, which have room for them, keep every formatting button in the toolbar', async ({ tabs }) => {
  const page = await open(tabs, '/pages/p1');
  await openStudyAi(page);
  await expect.poll(() => shown(page)).toEqual(all.filter((name) => name !== 'Link a note'));
  await page.close();

  const { page: session } = await tabs.openApp('/revision/session?notes=n1');
  await session.getByRole('button', { name: 'Edit note' }).click();
  await expect.poll(() => shown(session)).toEqual(all);
});

test('a list is made and undone from the menu with the mouse, and typing goes on in the note', async ({ tabs }) => {
  const page = await open(tabs, '/notes/n1');
  await openStudyAi(page);
  await text(page).click();
  await page.keyboard.press('End');
  const more = toolbar(page).getByRole('button', { name: 'More formatting' });

  await more.click();
  await page.getByRole('menuitemcheckbox', { name: 'Numbered list', checked: false }).click();

  await expect(text(page)).toBeFocused();
  await page.keyboard.type(' It makes ATP.');
  await expect(text(page).getByRole('listitem')).toHaveText('The powerhouse of the cell. It makes ATP.');
  await expect(page.getByRole('menu')).toHaveCount(0);

  await more.click();
  await page.getByRole('menuitemcheckbox', { name: 'Numbered list', checked: true }).click();
  await expect(text(page).getByRole('listitem')).toHaveCount(0);
});

test('a table is added and given a row from the menu with the keyboard', async ({ tabs }) => {
  const page = await open(tabs, '/notes/n1');
  await openStudyAi(page);
  await text(page).click();
  await page.keyboard.press('End');
  const more = toolbar(page).getByRole('button', { name: 'More formatting' });
  const choose = async (name: string, below: number) => {
    await more.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitemcheckbox', { name: 'Numbered list' })).toBeFocused();
    for (let step = 0; step < below; step += 1) await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem', { name })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(text(page)).toBeFocused();
    await expect(page.getByRole('menu')).toHaveCount(0);
  };

  await choose('Insert table', 2);
  await page.keyboard.type('War');
  await expect(text(page).getByRole('columnheader').first()).toHaveText('War');
  await expect(text(page).getByRole('row')).toHaveCount(3);

  await choose('Add row below', 3);
  await expect(text(page).getByRole('row')).toHaveCount(4);
});

test('the keyboard shows which of two ticked items it is on', async ({ tabs }) => {
  const seed = await tabs.openApp('/');
  await seed.holds();
  await seed.write('createNote', 'alice', 'n1', { title: 'Loops', content: '1. Count up\n\n   ```\n   i += 1\n   ```', tags: [], topicId: null });
  await seed.close();
  const { page } = await tabs.openApp('/notes/n1');
  await page.setViewportSize({ width: 1280, height: 800 });
  await openStudyAi(page);
  await text(page).getByText('i += 1').click();
  await expect(toolbar(page).getByRole('button', { name: 'Code', includeHidden: true })).toHaveAttribute('aria-pressed', 'true');
  await toolbar(page).getByRole('button', { name: 'More formatting' }).focus();
  await page.keyboard.press('Enter');
  const list = page.getByRole('menuitemcheckbox', { name: 'Numbered list', checked: true });
  const code = page.getByRole('menuitemcheckbox', { name: 'Code', checked: true });
  const look = (item: typeof list) =>
    item.evaluate((element) => {
      const { backgroundColor, boxShadow, outlineStyle } = getComputedStyle(element);
      return { backgroundColor, boxShadow, outlineStyle };
    });

  await expect(list).toBeFocused();
  expect(await look(list)).not.toEqual(await look(code));
  await page.keyboard.press('ArrowDown');
  await expect(code).toBeFocused();
  expect(await look(code)).not.toEqual(await look(list));
});
