import type { Locator } from '@playwright/test';

import { expect, test } from '../../storage/browser/fixtures';

const longWord = 'IMG_20261231_'.repeat(16);

const boxes = async (items: Locator) => {
  const found = [];
  for (const item of await items.all()) found.push((await item.boundingBox())!);
  return found;
};

test('lays out the streak, the stages and long titles without overlaps from 800 pixels up', async ({ tabs }) => {
  const seeding = await tabs.openApp('/');
  await seeding.holds();
  await seeding.write('createDocument', { id: 'deck', userId: 'alice', contentType: 'deck', title: 'Deck_'.repeat(40) });
  await seeding.write('createDocument', {
    id: 'note',
    userId: 'alice',
    contentType: 'note',
    title: longWord,
    content: 'Text.',
    topicId: 'deck',
    reviewData: { nextReviewDate: new Date(Date.now() - 86_400_000).toISOString() },
  });
  const { page } = await tabs.openApp('/');
  const recent = page.getByRole('region', { name: 'Recently captured' });
  await expect(recent.getByRole('link', { name: longWord })).toBeVisible({ timeout: 15_000 });

  for (const width of [800, 1000, 1280, 1600]) {
    await page.setViewportSize({ width, height: 900 });
    const at = `at ${width} pixels wide`;

    const days = await boxes(page.getByRole('list', { name: 'Last week and this week' }).locator('.home-streak-dot'));
    expect.soft(days, at).toHaveLength(14);
    for (let n = 1; n < days.length; n++) {
      expect.soft(days[n]!.x - (days[n - 1]!.x + days[n - 1]!.width), `${at}, day ${n}`).toBeGreaterThanOrEqual(2);
    }

    const stages = await boxes(page.locator('.home-bucket'));
    const rows = [...new Set(stages.map((stage) => Math.round(stage.y)))].map((y) => stages.filter((stage) => Math.round(stage.y) === y).length);
    expect.soft([[4], [2, 2]], at).toContainEqual(rows);

    const spilling = await page.locator('.home').evaluate((home) => {
      const right = home.getBoundingClientRect().right;
      return [...home.querySelectorAll('a, section, .home-due-legend > span')]
        .filter((element) => element.getBoundingClientRect().right > right || element.scrollWidth > element.clientWidth + 1)
        .map((element) => element.className);
    });
    expect.soft(spilling, at).toEqual([]);
  }
});
