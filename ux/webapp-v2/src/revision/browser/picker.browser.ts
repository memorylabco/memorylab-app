import type { Locator } from '@playwright/test';

import { expect, test, type Tabs } from '../../storage/browser/fixtures';

const created = Date.parse('2026-01-01T09:00:00.000Z');
const base = { userId: 'alice', createdAt: created, updatedAt: created, _deleted: false };

// Three of the decks have a note due.
const documents = Array.from({ length: 30 }, (_, i) => String(i + 1).padStart(2, '0')).flatMap((n, i) => [
  { ...base, id: `d${n}`, contentType: 'deck', title: `Deck ${n}` },
  ...(i < 3
    ? [{ ...base, id: `n${n}`, contentType: 'note', title: `Note ${n}`, content: 'Text.', tags: [], topicId: `d${n}`, reviewData: { nextReviewDate: new Date(created).toISOString() } }]
    : []),
]);

async function openPicker(tabs: Tabs, width: number, height: number) {
  const seeder = await tabs.openApp('/');
  await seeder.holds();
  await seeder.write('storePull', 'alice', documents as never, { token: 'seeded' });
  const tab = await tabs.openApp('/revision');
  await tab.page.setViewportSize({ width, height });
  const dialog = tab.page.getByRole('dialog', { name: 'Start revision' });
  await expect(dialog.getByText('3 notes', { exact: true }).last()).toBeAttached();
  return { ...tab, dialog, start: dialog.getByRole('button', { name: 'Start' }) };
}

/** Whether all of an element is in the window, with nothing over its middle. */
const inSight = (element: Locator) =>
  element.evaluate((node) => {
    const { left, right, top, bottom } = node.getBoundingClientRect();
    if (left < 0 || top < 0 || right > window.innerWidth || bottom > window.innerHeight) return false;
    return node.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2));
  });

for (const [name, width, height] of [
  ['1280 by 800', 1280, 800],
  ['800 by 700', 800, 700],
  ['1280 by 800 zoomed to 200%', 640, 400],
] as const) {
  test(`Start and the count of notes stay in view under a long list of decks, in a window ${name}`, async ({ tabs }) => {
    const { dialog, start } = await openPicker(tabs, width, height);
    const count = dialog.getByRole('status');
    const last = dialog.getByText('Deck 30');
    await expect.poll(() => inSight(dialog)).toBe(true);
    expect(await inSight(start)).toBe(true);
    expect(await inSight(count)).toBe(true);
    expect(await inSight(dialog.getByRole('checkbox', { name: 'Everything due' }))).toBe(true);

    await last.scrollIntoViewIfNeeded();

    expect(await inSight(last)).toBe(true);
    expect(await inSight(start)).toBe(true);
    expect(await inSight(count)).toBe(true);
  });
}

test('the keyboard scrolls to the decks with nothing due, and Enter still starts the session from there', async ({ tabs }) => {
  const { page, dialog, start } = await openPicker(tabs, 1280, 800);
  await expect.poll(() => inSight(dialog)).toBe(true);
  const last = dialog.getByText('Deck 30');

  for (let presses = 0; presses < 3 && !(await inSight(last)); presses++) {
    await page.keyboard.press('Tab');
    await page.keyboard.press('End');
    await page.waitForTimeout(500);
  }

  expect(await inSight(last)).toBe(true);
  expect(await inSight(start)).toBe(true);
  await page.keyboard.press('Enter');
  await expect(page.getByText('1 of 3', { exact: true })).toBeVisible({ timeout: 15_000 });
});
