import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';

const count = 5000;
const pageCount = 200;
const created = Date.parse('2026-01-01T09:00:00.000Z');

const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });

// Each note a minute newer than the last, with a body long enough that sending it would show in the reply's size.
const documents = () => [
  ...['d1', 'd2', 'd3'].map((id) => ({
    id,
    userId: 'alice',
    contentType: 'deck',
    title: `Deck ${id}`,
    createdAt: created,
    updatedAt: created,
    _deleted: false,
  })),
  { id: 'd4', userId: 'alice', contentType: 'deck', title: 'Glacier deck', createdAt: created, updatedAt: created, _deleted: false },
  ...Array.from({ length: count }, (_, i) => ({
    id: `n${i + 1}`,
    userId: 'alice',
    contentType: 'note',
    title: `Note ${i + 1}`,
    content: `**What** note ${i + 1} says, in [[a link]] and at some length so its body is long. `.repeat(20),
    tags: [],
    topicId: `d${(i % 3) + 1}`,
    isArchived: i === count - 1,
    reviewData: { nextReviewDate: new Date(created + 86_400_000 * 400).toISOString() },
    createdAt: created + i * 60_000,
    updatedAt: created + i * 60_000,
    _deleted: false,
  })),
  ...Array.from({ length: pageCount }, (_, i) => ({
    id: `p${i + 1}`,
    userId: 'alice',
    contentType: 'page',
    title: `Page ${i + 1}`,
    content: { type: 'doc', content: Array.from({ length: 30 }, (_, j) => paragraph(`Paragraph ${j} of page ${i + 1}, on glaciers and moraines.`)) },
    parentId: i > 0 ? 'p1' : null,
    createdAt: created,
    updatedAt: created + i,
    _deleted: false,
  })),
];

const median = (times: number[]) => times.sort((a, b) => a - b)[Math.floor(times.length / 2)]!;

async function timeReads(page: Page, query: string, runs = 5) {
  return page.evaluate(
    async ([query, runs]) => {
      const times: number[] = [];
      let size = 0;
      for (let run = 0; run < runs; run++) {
        const start = performance.now();
        const result = await window.app.storage.read('search', 'alice', query);
        times.push(performance.now() - start);
        size = JSON.stringify(result).length;
      }
      return { times, size };
    },
    [query, runs] as const,
  );
}

/** Types the query, and times each keystroke until the list shows that query's results, marked in the titles. */
async function timeKeystrokes(page: Page, typed: string) {
  const keystrokes: number[] = [];
  for (let i = 1; i <= typed.length; i++) {
    const prefix = typed.slice(0, i);
    // A trailing space searches for what was there before it.
    if (prefix.endsWith(' ')) {
      await page.keyboard.type(' ');
      continue;
    }
    const start = await page.evaluate(() => performance.now());
    await page.keyboard.type(typed[i - 1]!);
    await page.waitForFunction(
      (prefix) => document.querySelector('[role="dialog"] [role="option"] mark')?.textContent?.toLowerCase() === prefix,
      prefix,
    );
    keystrokes.push((await page.evaluate(() => performance.now())) - start);
  }
  return keystrokes;
}

// The emulated device decides whether the app takes ⌘ or Ctrl, and its Search button says which.
async function openSearch(page: Page) {
  const hint = await page.getByRole('button', { name: /^Search/ }).first().textContent();
  await page.keyboard.press(hint?.includes('⌘') ? 'Meta+k' : 'Control+k');
}

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Search' });
const field = (page: Page) => dialog(page).getByRole('combobox', { name: 'Search notes, decks and pages' });

test(`search stays quick to type into over ${count} notes and ${pageCount} pages, and opens results by keyboard`, async ({ tabs, context }, testInfo) => {
  test.setTimeout(120_000);
  const tab = await tabs.openApp('/');
  const { page } = tab;
  await tab.holds();
  await tab.write('storePull', 'alice', documents() as never, { token: 'seeded' });

  const first = await timeReads(page, 'glacier', 1);
  const every = await timeReads(page, 'note');
  const one = await timeReads(page, 'note 4999');
  const apart = await timeReads(page, 'length link says note');
  const nothing = await timeReads(page, 'zzzz');
  const pages = await timeReads(page, 'moraines');

  await openSearch(page);
  await expect(field(page)).toBeFocused();

  // SEARCH_BENCHMARK is for an idle machine. A busy CI runner takes up to twice as long.
  const quick = process.env.SEARCH_BENCHMARK ? 500 : 1_000;
  const keystrokes = await timeKeystrokes(page, 'note 4999');
  const medians = [median([...keystrokes])];
  // A shared CI runner can stall for several keystrokes at once, and a slow search is slow every time it is typed in.
  while (medians.at(-1)! >= quick && medians.length < 3) {
    await field(page).fill('');
    await expect(dialog(page).getByRole('group', { name: 'Notes · 1' })).toBeHidden();
    medians.push(median(await timeKeystrokes(page, 'note 4999')));
  }
  // A search this slow also misses what the steps below wait for.
  expect.soft(Math.min(...medians)).toBeLessThan(quick);
  await expect(dialog(page).getByRole('group', { name: 'Notes · 1' })).toBeVisible();

  await field(page).fill('note');
  await expect(dialog(page).getByRole('group', { name: `Notes · ${count.toLocaleString()}` })).toBeVisible();
  const drawn = await dialog(page).getByRole('option').count();
  expect(drawn).toBeLessThan(50);
  const detail = (await dialog(page).getByRole('option').first().textContent()) ?? '';
  expect(detail).not.toMatch(/\*\*|\[\[/);

  // A page's JSON says "type" in every node; its text never does.
  await field(page).fill('type');
  await expect(dialog(page).getByText('Nothing matches “type”')).toBeVisible();

  await field(page).fill('note 5000');
  await expect(dialog(page).getByRole('option', { name: /^Note 5000\s*Archived/ })).toBeVisible();

  // Another tab's write shows while the dialog is open.
  const other = await tabs.openApp('/notes');
  await field(page).fill('renamed');
  await expect(dialog(page).getByText('Nothing matches “renamed”')).toBeVisible();
  const sent = Date.now();
  await other.write('updateDocument', 'alice', 'n7', { title: 'Renamed note' });
  await expect(dialog(page).getByRole('option', { name: /^Renamed note/ })).toBeVisible();
  const afterWriteMs = Date.now() - sent;
  await other.close();

  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  expect(await tab.path()).toBe('/');

  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));

  await openSearch(page);
  await page.keyboard.type('glacier');
  await expect(dialog(page).getByRole('group', { name: 'Decks · 1' })).toBeVisible();
  await expect(dialog(page).getByRole('group', { name: `Pages · ${pageCount}` })).toBeVisible();
  // The deck is first, and below it the pages, the newest first.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowDown');
  await expect(dialog(page).getByRole('option', { name: /^Page 199/ })).toHaveAttribute('data-highlighted', '');
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeHidden();
  await expect.poll(() => tab.path()).toBe('/pages/p199');

  await openSearch(page);
  await page.keyboard.type('note 4999');
  await expect(dialog(page).getByRole('option', { name: /^Note 4999/ })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeHidden();
  await expect.poll(() => tab.path()).toBe('/notes/n4999');
  await context.setOffline(false);

  const timings = {
    'first search, page texts not yet kept (ms)': Math.round(first.times[0]!),
    'search matching every note, median of 5 (ms)': Math.round(median(every.times)),
    'search matching one note, median of 5 (ms)': Math.round(median(one.times)),
    'search matching every note on words apart, median of 5 (ms)': Math.round(median(apart.times)),
    'search matching nothing, median of 5 (ms)': Math.round(median(nothing.times)),
    'search matching every page, median of 5 (ms)': Math.round(median(pages.times)),
    'reply for every note (bytes)': every.size,
    'keystroke to its results shown, median (ms)': Math.round(medians[0]!),
    'the same, each time it was typed (ms)': medians.map(Math.round).join(' '),
    'keystroke to its results shown, slowest (ms)': Math.round(Math.max(...keystrokes)),
    'each keystroke to its results shown (ms)': keystrokes.map(Math.round).join(' '),
    "another tab's write to the open search showing it (ms)": afterWriteMs,
    'results drawn for every note': drawn,
  };
  testInfo.annotations.push({ type: 'timings', description: JSON.stringify(timings) });
  console.log(`${testInfo.project.name}: ${JSON.stringify(timings)}`);
  // The bodies of the notes it lists would come to more than this.
  expect(every.size).toBeLessThan(20_000);
});
