import type { Page } from '@playwright/test';

import { expect, test } from '../../storage/browser/fixtures';

const created = Date.parse('2026-01-01T09:00:00.000Z');
const base = { userId: 'alice', _deleted: false };

const deck = { ...base, id: 'cells', contentType: 'deck', title: 'Cell Biology', createdAt: created, updatedAt: created };

// Each note is newer than the last and comes before it by title, so both lists show later ones first.
const notes = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({
    ...base,
    id: `n${from + i}`,
    contentType: 'note',
    title: `Note ${1000 - from - i}`,
    content: 'What the note says.',
    tags: [],
    topicId: 'cells',
    createdAt: created + (from + i) * 60_000,
    updatedAt: created + (from + i) * 60_000,
  }));

const scrolled = (page: Page) => page.evaluate(() => Math.round(window.scrollY));

for (const { list, path } of [
  { list: 'All notes', path: '/notes' },
  { list: 'a deck', path: '/decks/cells' },
]) {
  test(`${list} scrolled to its end stays where it is as notes from another device arrive`, async ({ tabs }) => {
    const other = await tabs.openApp('/');
    await other.holds();
    await other.write('storePull', 'alice', [deck, ...notes(1, 300)] as never, { token: 'first' });
    const { page } = await tabs.openApp(path);
    await expect(page.getByRole('tab', { name: 'All 300' })).toBeVisible();
    await page.mouse.move(800, 500);
    const toEnd = () => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight - window.scrollY);
    // Chromium scrolls whatever is left of a longer turn once the page has grown.
    await page.mouse.wheel(0, Math.ceil(await toEnd()));
    await expect(page.getByRole('link', { name: /^Note 999/ })).toBeInViewport();
    await expect.poll(toEnd).toBeLessThan(2);
    const end = await scrolled(page);

    await other.write('storePull', 'alice', notes(301, 330) as never, { token: 'second' });

    await expect(page.getByRole('tab', { name: 'All 330' })).toBeVisible();
    await expect(page.getByRole('link', { name: /^Note 969/ })).toBeInViewport();
    expect(Math.abs((await scrolled(page)) - end)).toBeLessThan(2);
  });
}
