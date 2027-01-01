import type { Page } from '@playwright/test';

import { expect, test } from '../../storage/browser/fixtures';

const created = Date.parse('2026-01-01T09:00:00.000Z');

const documents = () =>
  Array.from({ length: 200 }, (_, i) => ({
    userId: 'alice',
    createdAt: created + i * 60_000,
    updatedAt: created,
    _deleted: false,
    id: `n${i + 1}`,
    contentType: 'note',
    title: `Note ${i + 1}`,
    content: `What note ${i + 1} says. `.repeat(i === 0 ? 2000 : 3),
    tags: [],
    topicId: null,
  }));

const scrolled = (page: Page) => page.evaluate(() => Math.round(window.scrollY));
const settings = (page: Page) => page.getByRole('dialog', { name: 'Settings' });

async function scrollDown(page: Page) {
  await expect(async () => {
    await page.evaluate(() => window.scrollTo(0, 1500));
    await page.waitForTimeout(200);
    expect(await scrolled(page)).toBe(1500);
  }).toPass();
}

// The top bar scrolls away with the page, so its link is followed without scrolling up to it.
const openSettings = async (page: Page) => {
  await page.getByRole('link', { name: 'Profile and settings' }).evaluate((link: HTMLElement) => link.click());
  await expect(settings(page)).toBeVisible();
};

for (const path of ['/notes', '/notes/n1']) {
  test(`Settings opens and closes over ${path} without moving it`, async ({ tabs }) => {
    const first = await tabs.openApp('/');
    await first.holds();
    await first.write('storePull', 'alice', documents() as never, { token: 'seeded' });
    await first.close();
    const tab = await tabs.openApp(path);
    const { page } = tab;
    const shown = page.getByRole('main').locator('h1').first();
    await expect(shown).toBeAttached();
    await scrollDown(page);

    await openSettings(page);
    expect(await scrolled(page)).toBe(1500);
    await page.waitForTimeout(300);
    expect(await scrolled(page)).toBe(1500);

    await settings(page).getByRole('button', { name: 'Close' }).click();
    await expect(settings(page)).toBeHidden();
    expect(await tab.path()).toBe(path);
    expect(await scrolled(page)).toBe(1500);
    await page.waitForTimeout(300);
    expect(await scrolled(page)).toBe(1500);

    await openSettings(page);
    await tab.back();
    await expect(settings(page)).toBeHidden();
    expect(await scrolled(page)).toBe(1500);
  });
}
