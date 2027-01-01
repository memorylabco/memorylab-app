import type { Locator, Page } from '@playwright/test';

import { expect, test, type Tabs } from '../../storage/browser/fixtures';

const long = Array.from({ length: 80 }, (_, n) => `Paragraph ${n} on how the inner membrane folds into cristae.`).join('\n\n');
const connected = 'Chemiosmosis, and how the proton gradient across the inner membrane drives it';

const panel = (page: Page) => page.getByRole('complementary', { name: 'Study AI' });
const box = (page: Page) => panel(page).getByRole('textbox', { name: 'Ask Study AI' });
const bar = (page: Page) => page.getByRole('banner');
const close = (page: Page) => panel(page).getByRole('button', { name: 'Close Study AI' });

async function openNote(tabs: Tabs) {
  const tab = await tabs.openApp('/notes/long');
  await tab.page.setViewportSize({ width: 1280, height: 800 });
  await tab.holds();
  await tab.write('createNote', 'alice', 'long', { title: 'Mitochondria', content: long, tags: [], topicId: null });
  await tab.write('createNote', 'alice', 'other', { title: connected, content: 'The gradient.', tags: [], topicId: null });
  await tab.write('saveConnection', 'alice', { fromNoteId: 'long', toNoteId: 'other' });
  await expect(tab.page.getByRole('textbox', { name: 'Note', exact: true })).toContainText('Paragraph 79');
  return tab.page;
}

async function openStudyAi(page: Page) {
  await bar(page).getByRole('button', { name: 'Open Study AI' }).click();
  await expect(panel(page).getByRole('button', { name: 'Start a new thread' })).toBeVisible();
}

const edges = (element: Locator) =>
  element.evaluate((each) => {
    const { top, right, bottom, left } = each.getBoundingClientRect();
    return { top: Math.round(top), right: Math.round(right), bottom: Math.round(bottom), left: Math.round(left) };
  });

const middle = async (element: Locator) => {
  const { top, bottom } = await element.evaluate((each) => each.getBoundingClientRect().toJSON());
  return (top + bottom) / 2;
};

test('Study AI reaches from the top of the window to the bottom however far the note is scrolled, and its box stays put', async ({ tabs }) => {
  const page = await openNote(tabs);
  await openStudyAi(page);
  await box(page).fill('Why cristae?');
  const at = (await box(page).boundingBox())!.y;

  for (const scrolled of [900, 0, 30, 64, 100_000, 20, 0]) {
    await page.evaluate((y) => window.scrollTo(0, y), scrolled);

    await expect.poll(() => edges(panel(page)), { message: `its edges, scrolled ${scrolled} px` }).toMatchObject({ top: 0, bottom: 800, right: 1280 });
    expect((await box(page).boundingBox())!.y, `its box, scrolled ${scrolled} px`).toBe(at);
  }
  await expect(box(page)).toBeFocused();

  await page.setViewportSize({ width: 1024, height: 600 });
  await expect.poll(() => edges(panel(page))).toMatchObject({ top: 0, bottom: 600, right: 1024 });
});

test('the top bar ends where Study AI starts, and the two are in line', async ({ tabs }) => {
  const page = await openNote(tabs);
  await openStudyAi(page);

  for (const width of [1440, 1280, 1000, 800]) {
    await page.setViewportSize({ width, height: 800 });

    // The panel's border is between them.
    await expect.poll(async () => (await edges(panel(page))).left - (await edges(bar(page))).right, { message: `${width} px` }).toBe(1);
    const line = await middle(bar(page).getByRole('link', { name: 'Profile and settings' }));
    expect(await middle(close(page)), `${width} px`).toBe(line);
    expect(await middle(panel(page).getByRole('button', { name: 'Start a new thread' })), `${width} px`).toBe(line);
  }
});

test('closing Study AI part way down a note leaves the note where it was, with the focus on the button that opens it again', async ({ tabs }) => {
  const page = await openNote(tabs);
  // Wide enough that no line of the note wraps with the panel open or closed.
  await page.setViewportSize({ width: 1440, height: 800 });
  await openStudyAi(page);
  await page.evaluate(() => window.scrollTo(0, 900));
  const line = page.getByText(/^Paragraph 25 /);
  await expect(line).toBeInViewport();
  const at = (await edges(line)).top;

  await close(page).click();

  await expect(panel(page)).toHaveCount(0);
  await expect(bar(page).getByRole('button', { name: 'Open Study AI' })).toBeFocused();
  expect((await edges(line)).top).toBe(at);
});

test('messages over the page stay clear of Study AI', async ({ tabs }) => {
  const page = await openNote(tabs);
  await openStudyAi(page);
  const clear = async (message: Locator, where: string) => {
    await expect(message, where).toBeVisible();
    await expect.poll(async () => (await edges(message)).right <= (await edges(panel(page))).left, { message: where }).toBe(true);
    expect((await edges(message)).left, where).toBeGreaterThanOrEqual(0);
  };

  await page.getByRole('button', { name: `Remove connection to ${connected}` }).click();
  const toast = page.getByRole('dialog', { name: /^Removed the connection/ });
  // Pointed at, it stays up.
  await toast.hover();
  await clear(toast, 'a toast');
  await page.setViewportSize({ width: 800, height: 800 });
  await clear(toast, 'a toast at 800 px');

  // As the app finds a later release in place of its own.
  await page.route('**/app.html', (route) => route.fulfill({ contentType: 'text/html', body: '<script type="module" src="/later.js"></script>' }));
  await page.evaluate(() => void window.dispatchEvent(new Event('vite:preloadError')));
  const updated = page.getByRole('alert').filter({ hasText: 'Memory Lab was updated' });
  for (const width of [800, 1280, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await clear(updated, `the update at ${width} px`);
  }
});
