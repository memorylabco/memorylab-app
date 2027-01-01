import type { Locator, Page } from '@playwright/test';

import { expect, test, type AppTab, type Tabs } from '../../storage/browser/fixtures';

const note = (content: string) => ({ title: 'Mitochondria', content, tags: [], topicId: null });
const long = Array.from({ length: 80 }, (_, at) => `Line ${at + 1}`).join('\n\n');

// A dialog hides what is under it from screen readers.
const tools = (page: Page) => page.getByRole('toolbar', { name: 'Formatting', includeHidden: true });
const search = (page: Page) => page.getByRole('dialog', { name: 'Search' });

// The app takes ⌘ on Apple devices and Ctrl elsewhere, and a browser's device emulation can say either.
async function press(page: Page, key: string) {
  const title = await page.getByRole('button', { name: 'Hide sidebar', includeHidden: true }).getAttribute('title');
  await page.keyboard.press(`${title?.includes('⌘') ? 'Meta' : 'Control'}+${key}`);
}

/** What a press would land on at points across where the two overlap, other than `over`. */
async function showingThrough(over: Locator, under: Locator) {
  const other = await under.elementHandle();
  return over.evaluate((top, below) => {
    const [a, b] = [top.getBoundingClientRect(), below!.getBoundingClientRect()];
    const [left, right] = [Math.max(a.left, b.left, 0), Math.min(a.right, b.right, innerWidth)];
    const [upper, lower] = [Math.max(a.top, b.top, 0), Math.min(a.bottom, b.bottom, innerHeight)];
    if (right - left < 20 || lower - upper < 20) return ['nothing, as the two do not overlap'];
    const found = new Set<string>();
    for (let across = 1; across < 20; across++) {
      for (let down = 1; down < 6; down++) {
        const at = document.elementFromPoint(left + ((right - left) * across) / 20, upper + ((lower - upper) * down) / 6);
        if (at && !top.contains(at)) found.add(at.closest('[aria-label]')?.getAttribute('aria-label') ?? at.className.toString());
      }
    }
    return [...found];
  }, other);
}

const expectOnTop = (over: Locator, under: Locator) => expect.poll(() => showingThrough(over, under)).toEqual([]);

async function seeded(tabs: Tabs, path: string): Promise<AppTab> {
  const seeder = await tabs.openApp('/');
  await seeder.holds();
  await seeder.write('createNote', 'alice', 'long', note(long));
  await seeder.write('createDocument', {
    id: 'page',
    userId: 'alice',
    contentType: 'page',
    title: 'Respiration',
    content: { type: 'doc', content: long.split('\n\n').map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) },
  });
  const tab = await tabs.openApp(path);
  await tab.page.setViewportSize({ width: 1280, height: 560 });
  return tab;
}

const places = [
  { name: 'a new note', path: '/notes/new' },
  { name: 'a note', path: '/notes/long', text: 'Line 80' },
  { name: 'a page', path: '/pages/page', text: 'Line 80' },
];

for (const { name, path, text } of places) {
  test(`search is on top of the formatting tools of ${name}, scrolled or not`, async ({ tabs }) => {
    const { page } = await seeded(tabs, path);
    await expect(tools(page)).toBeVisible();
    if (text) await expect(page.getByText(text, { exact: true })).toBeAttached();

    for (const scrolled of [false, true]) {
      if (scrolled) {
        await page.evaluate(() => window.scrollTo(0, 300));
        await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(50);
      }
      await press(page, 'k');
      await expect(search(page)).toBeVisible();
      // What holds the dialog covers the whole window.
      await expectOnTop(search(page).locator('..'), tools(page));
      await page.keyboard.press('Escape');
      await expect(search(page)).toBeHidden();
    }
  });
}

const opened: { name: string; open: (page: Page) => Promise<Locator> }[] = [
  {
    name: 'the question asked before deleting the note',
    open: async (page) => {
      await page.getByRole('button', { name: 'Note options' }).click();
      await page.getByRole('menuitem', { name: 'Delete note…' }).click();
      return page.getByRole('alertdialog').locator('..');
    },
  },
  {
    name: 'New deck',
    open: async (page) => {
      await page.getByRole('button', { name: 'New deck' }).click();
      return page.getByRole('dialog', { name: 'New deck' }).locator('..');
    },
  },
  {
    name: 'the sidebar shown beside Study AI',
    open: async (page) => {
      await page.setViewportSize({ width: 800, height: 560 });
      await page.getByRole('button', { name: 'Open Study AI' }).click();
      await page.getByRole('button', { name: 'Show sidebar' }).click();
      return page.getByRole('dialog', { name: 'Sidebar' });
    },
  },
];

for (const { name, open } of opened) {
  test(`${name} is on top of the formatting tools`, async ({ tabs }) => {
    const { page } = await seeded(tabs, '/notes/long');
    await expect(page.getByText('Line 80', { exact: true })).toBeAttached();

    await expectOnTop(await open(page), tools(page));
  });
}

test('search is on top of the prompt that asks AI about the selected text', async ({ tabs }) => {
  const { page, editor } = await seeded(tabs, '/notes/new');
  await editor.click();
  await page.keyboard.type('The matrix holds the enzymes.');
  await page.keyboard.press('ControlOrMeta+a');
  await press(page, 'j');
  const prompt = page.getByRole('dialog', { name: 'Ask AI about the selected text' });
  await expect(prompt).toBeVisible();

  await press(page, 'k');

  await expect(search(page)).toBeVisible();
  await expectOnTop(search(page).locator('..'), page.locator('.writing-assist'));
});
