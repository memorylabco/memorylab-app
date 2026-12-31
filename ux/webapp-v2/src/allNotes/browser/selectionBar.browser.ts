import type { Locator, Page } from '@playwright/test';

import { expect, test, type Tabs } from '../../storage/browser/fixtures';

const created = Date.parse('2026-01-01T09:00:00.000Z');

const documents = Array.from({ length: 60 }, (_, i) => ({
  id: `n${i + 1}`,
  userId: 'alice',
  contentType: 'note',
  title: `Note ${i + 1}`,
  content: 'What the note says.',
  tags: [],
  topicId: null,
  createdAt: created + i * 60_000,
  updatedAt: created + i * 60_000,
  _deleted: false,
}));

const bar = (page: Page) => page.getByRole('toolbar', { name: 'Selected notes' });
const tick = (page: Page, note: number) => page.getByRole('checkbox', { name: `Select Note ${note}`, exact: true });

/** Opens All notes, scrolls half-way down it and ticks the note there. */
async function tickHalfWay(tabs: Tabs, width: number) {
  const seeder = await tabs.openApp('/');
  await seeder.holds();
  await seeder.write('storePull', 'alice', documents as never, { token: 'seeded' });
  const { page } = await tabs.openApp('/notes');
  await page.setViewportSize({ width, height: 800 });
  await expect(page.getByRole('tab', { name: 'All 60' })).toBeVisible();
  // Only the rows near the window are drawn.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight / 2));
  await tick(page, 30).check();
  await expect(bar(page)).toBeAttached();
  return page;
}

/** Whether the middle of an element is what a press there would land on. */
const uncovered = (element: Locator) =>
  element.evaluate((node) => {
    const { x, y, width, height } = node.getBoundingClientRect();
    return node.contains(document.elementFromPoint(x + width / 2, y + height / 2));
  });

async function failToArchive(page: Page) {
  await page.evaluate(() => {
    const post = Worker.prototype.postMessage;
    // Storage refuses a write it has no function for.
    Worker.prototype.postMessage = function (message, ...rest: []) {
      const refused = message.call?.name === 'archiveNotes' ? { ...message, call: { ...message.call, name: 'refused' } } : message;
      post.call(this, refused, ...rest);
    };
  });
  // A click by the mouse would scroll to an action out of view first.
  await bar(page).getByRole('button', { name: 'Archive' }).dispatchEvent('click');
}

for (const width of [1280, 700]) {
  test(`the actions for a note ticked far down All notes stay in view at every scroll position, ${width} px wide`, async ({ tabs }) => {
    const page = await tickHalfWay(tabs, width);

    const archive = bar(page).getByRole('button', { name: 'Archive' });
    await expect(bar(page)).toBeInViewport({ ratio: 1 });
    expect(await uncovered(archive)).toBe(true);
    for (const edge of ['bottom', 'top'] as const) {
      await page.evaluate((to) => window.scrollTo(0, to === 'top' ? 0 : document.documentElement.scrollHeight), edge);
      const row = tick(page, edge === 'top' ? 60 : 1);
      await expect(row).toBeInViewport({ ratio: 1 });
      await expect(bar(page)).toBeInViewport({ ratio: 1 });
      expect(await uncovered(row), `the row at the ${edge}`).toBe(true);
      expect(await uncovered(archive), `Archive at the ${edge}`).toBe(true);
    }

    await archive.click();
    await expect(page.getByRole('tab', { name: 'All 59' })).toBeVisible();
  });
}

test('moving the focus up the list keeps the row it is on clear of the actions', async ({ tabs }) => {
  const page = await tickHalfWay(tabs, 1280);

  // As Shift+Tab does, which in Safari reaches a checkbox only with a setting on.
  for (let note = 31; note <= 42; note++) {
    await tick(page, note).focus();
    expect(await uncovered(tick(page, note)), `Note ${note}`).toBe(true);
  }
});

test('moving the focus up the list keeps the row it is on clear of the actions and a failure, wrapped in a narrow window', async ({ tabs }) => {
  const page = await tickHalfWay(tabs, 500);
  await failToArchive(page);
  await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 });

  for (let note = 31; note <= 42; note++) {
    await tick(page, note).focus();
    expect(await uncovered(tick(page, note)), `Note ${note}`).toBe(true);
  }
});

test('moving the focus from the first row up to Select all shows it clear of the actions', async ({ tabs }) => {
  const page = await tickHalfWay(tabs, 1280);
  const first = tick(page, 60);
  await page.evaluate(() => window.scrollTo(0, 0));
  // The first row just under the actions, so Select all is behind them.
  await first.evaluate((row) => window.scrollBy(0, row.getBoundingClientRect().top - 76));
  await first.focus();
  await first.evaluate((row) => window.scrollBy(0, row.getBoundingClientRect().top - 76));
  const all = page.getByRole('checkbox', { name: 'Select all' });
  expect(await uncovered(all)).toBe(false);

  await all.focus();

  expect(await uncovered(all)).toBe(true);
});

test('an action that fails far down All notes says so in view', async ({ tabs }) => {
  const page = await tickHalfWay(tabs, 1280);
  await failToArchive(page);

  const alert = page.getByRole('alert').filter({ hasText: 'couldn’t archive those notes' });
  await expect(alert).toBeInViewport({ ratio: 1 });
  expect(await uncovered(alert)).toBe(true);
});
