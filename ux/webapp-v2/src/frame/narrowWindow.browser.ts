import type { Locator, Page } from '@playwright/test';

import { expect, test, type Tabs } from '../storage/browser/fixtures';

const now = Date.now();
const day = 86_400_000;
const base = { userId: 'alice', createdAt: now - 9 * day, updatedAt: now - 9 * day, _deleted: false };
const deckName = 'The cell and everything that goes on inside it';

const documents = [
  { ...base, id: 't1', contentType: 'topic', title: 'Biology for the second year' },
  { ...base, id: 'd1', contentType: 'deck', title: deckName, topicId: 't1' },
  // Enough rows that those out of view stand as one spacer across the table.
  ...Array.from({ length: 120 }, (_, i) => ({
    ...base,
    id: `n${i}`,
    contentType: 'note',
    title: `Note ${i} on a part of the cell with quite a long name`,
    content: 'What it says, at more length than a row has room for in any window a person would use.',
    tags: ['a-very-long-tag-that-somebody-really-did-write', 'and-another-one-after-it'],
    topicId: 'd1',
    isArchived: false,
    flashcard: { front: 'Q', back: 'A' },
    cloze: { text: 'The {{cell}}' },
    reviewData: { nextReviewDate: new Date(now + (i + 2) * day).toISOString() },
  })),
];

async function openAt(tabs: Tabs, path: string, width: number) {
  const seeder = await tabs.openApp('/');
  await seeder.holds();
  await seeder.write('storePull', 'alice', documents as never, { token: 'seeded' });
  const { page } = await tabs.openApp(path);
  await page.setViewportSize({ width, height: 700 });
  return page;
}

const sidewaysRoom = (table: Locator) => table.evaluate((element) => element.parentElement!.scrollWidth - element.parentElement!.clientWidth);

async function expectOneRow(page: Page) {
  const bar = page.getByRole('banner');
  const { height, width, x } = (await bar.boundingBox())!;
  expect(height).toBeLessThanOrEqual(65);
  const profile = (await bar.getByRole('link', { name: 'Profile and settings' }).boundingBox())!;
  expect(x + width - (profile.x + profile.width)).toBeLessThanOrEqual(28);
  const current = bar.getByText(deckName);
  await expect(current).toBeInViewport({ ratio: 1 });
  expect((await current.boundingBox())!.width).toBeGreaterThan(60);
}

test('the top bar keeps to one row in an 800 px window, its buttons at the right and its breadcrumb shortened', async ({ tabs }) => {
  const page = await openAt(tabs, '/decks/d1', 800);
  await expect(page.getByRole('heading', { level: 1, name: deckName })).toBeVisible();

  await expectOneRow(page);
  await page.context().setOffline(true);
  await expect(page.getByRole('banner').getByText('Offline')).toBeVisible();
  await expectOneRow(page);
});

test('a deck shows each note with its next review in an 800 px window, without scrolling sideways', async ({ tabs }) => {
  const page = await openAt(tabs, '/decks/d1', 800);
  const table = page.getByRole('table', { name: 'Notes' });
  const row = table.getByRole('row').filter({ hasText: 'Note 0 on' });

  await expect(row.getByRole('link')).toBeInViewport({ ratio: 1 });
  await expect(row.getByText('In 2 days')).toBeInViewport({ ratio: 1 });
  expect((await row.getByRole('link').boundingBox())!.width).toBeGreaterThan(200);
  expect(await sidewaysRoom(table)).toBe(0);
});

test('a deck with long tags shows all its columns in a 1280 px window', async ({ tabs }) => {
  const page = await openAt(tabs, '/decks/d1', 1280);
  const table = page.getByRole('table', { name: 'Notes' });
  const row = table.getByRole('row').filter({ hasText: 'Note 0 on' });

  for (const shown of ['Flashcard · Cloze', /#a-very-long-tag/, 'In 2 days', '1 week ago']) {
    await expect(row.getByRole('cell', { name: shown })).toBeInViewport({ ratio: 1 });
  }
  expect((await row.getByRole('link').boundingBox())!.width).toBeGreaterThan(250);
  expect(await sidewaysRoom(table)).toBe(0);
});

test('All notes shows each note with its deck in an 800 px window, without scrolling sideways', async ({ tabs }) => {
  const page = await openAt(tabs, '/notes', 800);
  const table = page.getByRole('table', { name: 'Notes' });
  const row = table.getByRole('row').filter({ hasText: 'Note 0 on' });

  await expect(row.getByRole('link')).toBeInViewport({ ratio: 1 });
  await expect(row.getByText(deckName)).toBeInViewport({ ratio: 1 });
  expect((await row.getByRole('link').boundingBox())!.width).toBeGreaterThan(200);
  expect(await sidewaysRoom(table)).toBe(0);
});
