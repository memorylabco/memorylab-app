import type { Locator, Page } from '@playwright/test';

import { expect, test, type Tabs } from '../../storage/browser/fixtures';

const created = Date.parse('2026-01-01T09:00:00.000Z');
const base = { userId: 'alice', createdAt: created, updatedAt: created, _deleted: false };
const numbered = (count: number, name: string) => Array.from({ length: count }, (_, i) => `${name} ${String(i + 1).padStart(2, '0')}`);

const documents = [
  ...numbered(40, 'Topic').map((title, i) => ({ ...base, id: `t${i}`, contentType: 'topic', title })),
  ...numbered(40, 'Deck').map((title, i) => ({ ...base, id: `d${i}`, contentType: 'deck', title })),
  ...numbered(40, 'Page').map((title, i) => ({ ...base, id: `p${i}`, contentType: 'page', title, content: '', parentId: null, isArchived: false })),
  { ...base, id: 'n1', contentType: 'note', title: 'Krebs cycle', content: 'Turns twice.', tags: [], topicId: 'd0', isArchived: false },
  { ...base, id: 'n2', contentType: 'note', title: 'Tagged', content: 'Holds the tags.', tags: numbered(40, 'tag'), topicId: null, isArchived: false },
];

async function openAt(tabs: Tabs, path: string, size: { width: number; height: number }) {
  const seeder = await tabs.openApp('/');
  await seeder.holds();
  await seeder.write('storePull', 'alice', documents as never, { token: 'seeded' });
  const { page } = await tabs.openApp(path);
  await page.setViewportSize(size);
  return page;
}

/** The popover's box once it has finished opening, which it does with a small change of scale. */
async function settledBox(popover: Locator) {
  await popover.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
  return (await popover.boundingBox())!;
}

async function expectInsideWindow(page: Page, popover: Locator) {
  const { width, height } = page.viewportSize()!;
  await expect
    .poll(async () => {
      const box = (await popover.boundingBox())!;
      return box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height;
    }, 'the popover is inside the window')
    .toBe(true);
}

const pickers = [
  { name: "a note's Add tag", path: '/notes/n1', button: 'Add tag', title: 'Add tag', field: 'Tag', last: 'tag 40' },
  { name: "All notes' Add tag", path: '/notes', button: 'Add tag', title: 'Add tag', field: 'Tag', last: 'tag 40' },
  { name: "All notes' Move to deck", path: '/notes', button: 'Move to deck', title: 'Move to deck', field: 'Find a deck', last: 'Deck 40' },
];

for (const { name, path, button, title, field, last } of pickers) {
  for (const size of [
    { width: 1280, height: 800 },
    { width: 1280, height: 480 },
  ]) {
    test(`${name} stays inside a ${size.width} x ${size.height} window, its keys scrolling the list and not the page`, async ({ tabs }) => {
      const page = await openAt(tabs, path, size);
      if (path === '/notes') await page.getByRole('checkbox', { name: 'Select Krebs cycle' }).check();
      await page.getByRole('button', { name: button }).click();
      const popover = page.getByRole('dialog', { name: title });
      const input = popover.getByRole('combobox', { name: field });
      await expect(input).toBeFocused();

      await expectInsideWindow(page, popover);
      await expect(input).toBeInViewport({ ratio: 1 });
      const scrolled = await page.evaluate(() => window.scrollY);

      // Up from the first choice goes to the last.
      await input.press('ArrowUp');
      const lastOption = popover.getByRole('option', { name: last });
      if ((await lastOption.getAttribute('data-highlighted')) === null) await input.press('ArrowUp');

      await expect(lastOption).toBeInViewport({ ratio: 1 });
      await expect(input).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
    });
  }
}

test("a note's Add tag stays where it opened while typing shortens its list", async ({ tabs }) => {
  const page = await openAt(tabs, '/notes/n1', { width: 1280, height: 800 });
  await page.getByRole('button', { name: 'Add tag' }).click();
  const popover = page.getByRole('dialog', { name: 'Add tag' });
  const opened = await settledBox(popover);

  await popover.getByRole('combobox', { name: 'Tag' }).fill('tag 40');
  await expect(popover.getByRole('option')).toHaveCount(1);
  await expect.poll(async () => (await popover.boundingBox())!.height).toBeLessThan(opened.height);

  expect(await popover.boundingBox()).toMatchObject({ x: opened.x, y: opened.y });
});

test("a page's Move to keeps its rows at full height, however many pages there are", async ({ tabs }) => {
  const page = await openAt(tabs, '/pages/p0', { width: 1280, height: 800 });
  await page.getByRole('button', { name: 'Page options' }).click();
  await page.getByRole('menuitem', { name: /^Move to/ }).click();
  const dialog = page.getByRole('dialog');

  const row = dialog.getByRole('radio', { name: 'Page 02' });
  await expect(row).toBeVisible();
  expect(await row.evaluate((element) => element.clientHeight)).toBe(40);
  await dialog.getByRole('radio', { name: 'Page 40' }).click();

  await expect(dialog).toBeHidden();
});

test("a deck's Move to topic stays inside a short window, down to its new topic", async ({ tabs }) => {
  const page = await openAt(tabs, '/decks/d0', { width: 1280, height: 420 });
  await page.getByRole('button', { name: 'Deck options' }).click();
  const popover = page.getByRole('dialog', { name: 'Deck options' });
  await popover.getByRole('button', { name: /^Move to topic/ }).click();

  await expectInsideWindow(page, popover);
  await popover.getByRole('textbox', { name: 'Or a new topic' }).fill('Botany');
  await popover.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(popover.getByRole('button', { name: 'Move to topic Botany' })).toBeVisible();
});
