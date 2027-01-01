import type { Page } from '@playwright/test';

import { expect, test, type AppTab, type Tabs } from '../storage/browser/fixtures';

const created = Date.parse('2026-01-01T09:00:00.000Z');
const base = { userId: 'alice', createdAt: created, updatedAt: created, _deleted: false };

const documents = () => [
  { ...base, id: 'cells', contentType: 'deck', title: 'Cell Biology' },
  ...Array.from({ length: 300 }, (_, i) => ({
    ...base,
    id: `n${i + 1}`,
    contentType: 'note',
    title: i % 2 ? `Even ${i + 1}` : `Odd ${i + 1}`,
    content: `What note ${i + 1} says. `.repeat(i === 200 ? 2000 : 3),
    tags: [],
    topicId: 'cells',
    createdAt: created + i * 60_000,
  })),
  ...Array.from({ length: 80 }, (_, i) => ({
    ...base,
    id: `a${i + 1}`,
    contentType: 'note',
    title: `Archived ${i + 1}`,
    content: 'Old.',
    tags: [],
    topicId: null,
    isArchived: true,
  })),
];

async function openAt(tabs: Tabs, path: string) {
  const tab = await tabs.openApp('/');
  await tab.holds();
  await tab.write('storePull', 'alice', documents() as never, { token: 'seeded' });
  await tab.close();
  const opened = await tabs.openApp(path);
  await opened.holds();
  return opened;
}

const scrolled = (page: Page) => page.evaluate(() => Math.round(window.scrollY));

/** Scrolls to the link and returns how far down it is, in steps until its row is drawn, as only the rows near the window are. */
async function scrollTo(page: Page, name: string | RegExp) {
  const link = page.getByRole('main').getByRole('link', { name });
  await page.mouse.move(800, 500);
  await expect(async () => {
    const next = await page.evaluate(() => Math.min(window.scrollY + 950, document.documentElement.scrollHeight - window.innerHeight - 1));
    // Chromium can freeze a page that a script scrolls again and again.
    await page.mouse.wheel(0, 1000);
    await expect.poll(() => scrolled(page), { intervals: [20] }).toBeGreaterThanOrEqual(next);
    // The rows there are drawn a frame later, and a slow browser would otherwise be scrolled past them first.
    await page.evaluate(async () => {
      for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
    });
    expect(await link.count()).toBe(1);
  }).toPass({ timeout: 30_000, intervals: [0] });
  // The row can be drawn outside the window, and a click would scroll to it.
  await link.scrollIntoViewIfNeeded();
  await stopped(page);
  return { link, down: await scrolled(page) };
}

/** Waits for a smooth scroll to end. */
const stopped = (page: Page) =>
  expect(async () => {
    const before = await scrolled(page);
    await page.waitForTimeout(200);
    expect(await scrolled(page)).toBe(before);
  }).toPass({ timeout: 10_000, intervals: [0] });

async function openAndGoBack(tab: AppTab, name: string | RegExp) {
  const { link, down } = await scrollTo(tab.page, name);
  expect(down).toBeGreaterThan(1000);
  await link.click();
  await expect(tab.title).toBeVisible();
  expect(await scrolled(tab.page)).toBe(0);
  await tab.back();
  await expect.poll(() => scrolled(tab.page)).toBe(down);
  await expect(link).toBeInViewport();
}

test('going back to All notes returns to the note opened, and the sidebar opens it at the top', async ({ tabs }) => {
  const tab = await openAt(tabs, '/notes');

  await openAndGoBack(tab, /^Odd 201 /);

  const link = tab.page.getByRole('link', { name: /^Odd 201 / });
  const down = await scrolled(tab.page);
  await link.click();
  await expect(tab.title).toBeVisible();
  await tab.page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^All notes/ }).click();
  await expect(tab.page.getByRole('link', { name: /^Even 300 / })).toBeInViewport();
  expect(await scrolled(tab.page)).toBe(0);

  await tab.back();
  await expect(tab.title).toBeVisible();
  await tab.back();
  await expect(link).toBeInViewport();
  await expect.poll(() => scrolled(tab.page)).toBe(down);
});

test('going back to All notes returns to the note opened from its last row, and from a filtered list', async ({ tabs }) => {
  const tab = await openAt(tabs, '/notes');
  await openAndGoBack(tab, /^Odd 1 /);

  await tab.page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^All notes/ }).click();
  await expect.poll(() => scrolled(tab.page)).toBe(0);
  await tab.page.getByRole('searchbox', { name: 'Filter notes' }).fill('even');
  await expect(tab.page.getByRole('tab', { name: 'All 150' })).toBeVisible();
  await openAndGoBack(tab, /^Even 200 /);
  await expect(tab.page.getByRole('searchbox', { name: 'Filter notes' })).toHaveValue('even');
});

test('going back to a deck and to the archive returns to the note opened', async ({ tabs }) => {
  const tab = await openAt(tabs, '/decks/cells');
  await openAndGoBack(tab, 'Odd 201');

  await tab.page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Archive' }).click();
  await openAndGoBack(tab, /^Archived 40/);
});

test('scrolling straight after going back is not undone by the place the list was left', async ({ tabs }) => {
  const tab = await openAt(tabs, '/notes');
  const { page } = tab;
  const { link, down } = await scrollTo(page, /^Odd 201 /);
  await link.click();
  await expect(tab.title).toBeVisible();

  // Hovering over the list itself would scroll to its middle.
  await page.mouse.move(800, 500);
  await tab.back();
  await expect.poll(() => scrolled(page)).toBe(down);
  await page.mouse.wheel(0, -600);

  await expect.poll(() => scrolled(page)).toBeLessThan(down - 300);
  // Longer than any browser takes to scroll smoothly there.
  await page.waitForTimeout(1500);
  expect(await scrolled(page)).toBeLessThan(down - 300);
});

test('scrolling before the list is read again gives up the place it was left', async ({ tabs }) => {
  const tab = await openAt(tabs, '/notes');
  const { page } = tab;
  const { link } = await scrollTo(page, /^Odd 201 /);
  await link.click();
  await expect(tab.title).toBeVisible();
  await page.mouse.move(800, 500);
  await tab.test('freeze');
  await tab.back();
  await expect(page.getByRole('heading', { level: 1, name: 'All notes' })).toBeVisible();

  await page.mouse.wheel(0, 50);
  await page.waitForTimeout(300);
  await tab.test('thaw');

  await expect(page.getByRole('link', { name: /^Even 300 / })).toBeInViewport();
  await page.waitForTimeout(500);
  expect(await scrolled(page)).toBeLessThan(200);
});

test('going back to Connections shows the graph as it was zoomed', async ({ tabs }) => {
  const tab = await tabs.openApp('/connections');
  const { page } = tab;
  await tab.holds();
  for (const [id, title] of [['n1', 'Krebs cycle'], ['n2', 'Respiration'], ['n3', 'Mitochondria']] as const) {
    await tab.write('createNote', 'alice', id, { title, content: '', tags: [], topicId: null });
  }
  await tab.write('saveConnection', 'alice', { fromNoteId: 'n1', toNoteId: 'n2' });
  const graph = page.getByRole('img', { name: 'Graph of 3 notes' });
  await expect(graph).toHaveAttribute('aria-busy', 'false', { timeout: 15_000 });
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await page.mouse.move(0, 0);
  await page.waitForTimeout(300);
  const drawing = () => graph.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  const before = await drawing();

  await page.getByRole('list', { name: 'Notes in the graph' }).getByRole('button', { name: 'Krebs cycle' }).dispatchEvent('click');
  await expect(tab.title).toBeVisible();
  await tab.back();

  await expect(graph).toHaveAttribute('aria-busy', 'false', { timeout: 15_000 });
  await expect.poll(async () => (await drawing()) === before).toBe(true);
});
