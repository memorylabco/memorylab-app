import type { Locator } from '@playwright/test';

import { expect, test, type AppTab, type Tabs } from '../../storage/browser/fixtures';

const lines = (count: number) => Array.from({ length: count }, (_, at) => `Line ${at + 1}`);

type Kind = { path: string; seed: (tab: AppTab, count: number) => Promise<unknown>; text: (tab: AppTab) => Locator; what: string };

const kinds: Kind[] = [
  {
    what: 'note',
    path: '/notes/long',
    seed: (tab, count) => tab.write('createNote', 'alice', 'long', { title: 'Long', content: lines(count).join('\n\n'), tags: [], topicId: null }),
    text: (tab) => tab.editor,
  },
  {
    what: 'page',
    path: '/pages/long',
    seed: (tab, count) =>
      tab.write('createDocument', {
        id: 'long',
        userId: 'alice',
        contentType: 'page',
        title: 'Long',
        content: { type: 'doc', content: lines(count).map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) },
      }),
    text: (tab) => tab.page.getByRole('textbox', { name: 'Page', exact: true }),
  },
];

/** Two tabs on it, the second with an edit whose save waits until `stop`, which then finds the first tab's. */
async function openTwo(tabs: Tabs, { path, seed, text }: Kind, count: number, size = { width: 1280, height: 720 }) {
  const a = await tabs.openApp(path);
  await a.holds();
  await seed(a, count);
  await expect(text(a)).toContainText(`Line ${count}`);
  const b = await tabs.openApp(path, { hidden: true });
  await b.page.setViewportSize(size);
  await expect(text(b)).toContainText(`Line ${count}`);
  const stop = async () => {
    await b.test('freeze');
    await b.page.keyboard.type(' mine');
    await text(a).getByText('Line 1', { exact: true }).click();
    await a.page.keyboard.type(' theirs');
    await expect(a.page.getByRole('status').filter({ hasText: /^Saved/ })).toBeVisible();
    await b.test('thaw');
  };
  return { b, stop };
}

/** The top of the line, watched as each frame is drawn, so a move that is then put right counts too. */
async function watch(line: Locator) {
  await line.evaluate((element) => {
    const seen = ((window as unknown as { tops: number[] }).tops = [] as number[]);
    const note = () => {
      seen.push(Math.round(element.getBoundingClientRect().top));
      requestAnimationFrame(note);
    };
    note();
  });
  return () => line.page().evaluate(() => [...new Set((window as unknown as { tops: number[] }).tops)]);
}

for (const kind of kinds) {
  test(`a long ${kind.what} that stops saving says so, with both ways on, at the line being typed, which stays put`, async ({ tabs }) => {
    const { b, stop } = await openTwo(tabs, kind, 80);
    const last = kind.text(b).getByText(/^Line 80/);
    await last.click();
    await b.page.keyboard.press('End');
    const tops = await watch(last);

    await stop();

    const notice = b.page.getByRole('alert').filter({ hasText: 'was changed somewhere else' });
    await expect(notice).toBeInViewport({ ratio: 1 });
    await expect(b.page.getByRole('button', { name: 'Keep my version' })).toBeInViewport({ ratio: 1 });
    await expect(b.page.getByRole('button', { name: 'Use the other version' })).toBeInViewport({ ratio: 1 });
    await expect(b.page.getByText('Not saved', { exact: true })).toBeInViewport({ ratio: 1 });
    expect(await tops()).toHaveLength(1);

    await b.page.getByRole('button', { name: 'Keep my version' }).click();
    await expect(notice).toHaveCount(0);
    await expect(b.page.getByText(/^Saved/)).toBeInViewport({ ratio: 1 });
    await expect(last).toBeInViewport({ ratio: 1 });
  });

  test(`a short ${kind.what} in a tall window that stops saving keeps the line being typed where it was`, async ({ tabs }) => {
    const { b, stop } = await openTwo(tabs, kind, 6, { width: 1280, height: 1400 });
    const last = kind.text(b).getByText(/^Line 6/);
    await last.click();
    await b.page.keyboard.press('End');
    const tops = await watch(last);

    await stop();

    await expect(b.page.getByRole('button', { name: 'Keep my version' })).toBeInViewport({ ratio: 1 });
    expect(await tops()).toHaveLength(1);
  });

  test(`the line being typed in a ${kind.what} is never under what says it isn’t saved`.replace('’', "'"), async ({ tabs }) => {
    const { b, stop } = await openTwo(tabs, kind, 80);
    const text = kind.text(b);
    await text.getByText('Line 40', { exact: true }).click();
    await text.getByText('Line 40', { exact: true }).evaluate((line) => window.scrollBy(0, line.getBoundingClientRect().top - 60));
    await stop();
    const keep = b.page.getByRole('button', { name: 'Keep my version' });
    await expect(keep).toBeInViewport();
    const below = async (line: Locator) => (await line.boundingBox())!.y - (await b.page.getByText('See the other version').boundingBox())!.y;
    await expect.poll(() => below(text.getByText(/^Line 40/))).toBeGreaterThan(0);

    for (let up = 0; up < 20; up++) await b.page.keyboard.press('ArrowUp');

    await expect.poll(() => below(text.getByText(/^Line 20/))).toBeGreaterThan(0);
    await expect(text.getByText(/^Line 20/)).toBeInViewport({ ratio: 1 });
  });
}
