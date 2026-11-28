import { expect, test } from './fixtures';

const count = 5000;
const created = Date.parse('2026-01-01T09:00:00.000Z');

// Each note a minute newer than the last, so n1 is the oldest; a third are in no deck.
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
  ...Array.from({ length: count }, (_, i) => ({
    id: `n${i + 1}`,
    userId: 'alice',
    contentType: 'note',
    title: `Note ${i + 1}`,
    content: `What note ${i + 1} says, at some length so the row has a snippet to cut short. `.repeat(8),
    tags: [],
    topicId: i % 3 === 0 ? null : `d${(i % 3) + 1}`,
    isArchived: false,
    flashcard: i % 2 === 0 ? { front: 'Q', back: 'A' } : undefined,
    reviewData: { nextReviewDate: new Date(created + 86_400_000 * 400).toISOString() },
    createdAt: created + i * 60_000,
    updatedAt: created + i * 60_000,
    _deleted: false,
  })),
];

test(`All notes draws only the rows near the window of ${count} notes, and shows another tab's write`, async ({ tabs }, testInfo) => {
  const seeder = await tabs.openApp('/');
  await seeder.holds();
  await seeder.write('storePull', 'alice', documents() as never, { token: 'seeded' });
  const readMs = await seeder.page.evaluate(async () => {
    const times: number[] = [];
    for (let run = 0; run < 5; run++) {
      const start = performance.now();
      await window.app.storage.read('notesList', 'alice');
      times.push(performance.now() - start);
    }
    return times.sort((a, b) => a - b)[2]!;
  });

  const tab = await tabs.openApp('/notes');
  const page = tab.page;
  await expect(page.getByRole('tab', { name: `All ${count}` })).toBeVisible({ timeout: 30_000 });
  const shownMs = await page.evaluate(() => performance.now());
  const drawn = await page.locator('tr[data-row]').count();
  expect(drawn).toBeGreaterThan(0);
  expect(drawn).toBeLessThan(100);

  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(page.getByRole('link', { name: /^Note 1 / })).toBeVisible();

  const seen = page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const observer = new MutationObserver(() => {
          if (document.body.textContent?.includes('Note 1, changed')) {
            observer.disconnect();
            resolve(Date.now());
          }
        });
        observer.observe(document.body, { childList: true, subtree: true, characterData: true });
      }),
  );
  const sent = await seeder.page.evaluate(() => Date.now());
  await seeder.write('updateDocument', 'alice', 'n1', { title: 'Note 1, changed' });
  const afterWriteMs = (await seen) - sent;

  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByRole('checkbox', { name: 'Select all' }).check();
  await expect(page.getByText(`${count} notes selected`)).toBeVisible();
  const archiveStart = await page.evaluate(() => performance.now());
  await page.getByRole('toolbar', { name: 'Selected notes' }).getByRole('button', { name: 'Archive' }).click();
  await expect(page.getByRole('tab', { name: 'All 0' })).toBeVisible({ timeout: 30_000 });
  const archiveMs = (await page.evaluate(() => performance.now())) - archiveStart;
  expect((await seeder.read('archivedNotes', 'alice')).length).toBe(count);

  const timings = {
    'notesList read from the page, median of 5 (ms)': Math.round(readMs),
    'page open to the list shown (ms)': Math.round(shownMs),
    'rows drawn': drawn,
    "another tab's write to the list showing it (ms)": afterWriteMs,
    'Archive on every note, click to list empty (ms)': Math.round(archiveMs),
  };
  testInfo.annotations.push({ type: 'timings', description: JSON.stringify(timings) });
  console.log(`${testInfo.project.name}: ${JSON.stringify(timings)}`);
});
