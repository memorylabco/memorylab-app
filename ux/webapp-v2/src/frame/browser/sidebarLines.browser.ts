import type { Locator } from '@playwright/test';

import { expect, test, type Tabs } from '../../storage/browser/fixtures';

const long = 'The history of musical instruments in early modern Europe';

async function openSidebar(tabs: Tabs) {
  const { page, holds, write } = await tabs.openApp('/');
  await holds();
  const base = { userId: 'alice', isArchived: false };
  await write('createDocument', { ...base, id: 't1', contentType: 'topic', title: 'Biology' });
  await write('createDocument', { ...base, id: 'd1', contentType: 'deck', title: 'Cells', topicId: 't1' });
  await write('createDocument', { ...base, id: 'd2', contentType: 'deck', title: long });
  await write('createDocument', { ...base, id: 'n1', contentType: 'note', title: 'Osmosis', content: '', tags: [], reviewData: { nextReviewDate: new Date(Date.now() - 86_400_000).toISOString() } });
  for (const [id, title, parentId] of [
    ['p1', 'Thesis', null],
    ['p2', 'Chapter one', 'p1'],
    ['p3', 'Sources', 'p2'],
    ['p4', 'Reading list', null],
    ['p5', long, null],
    ['p6', 'Appendix', 'p5'],
  ] as const) {
    await write('createDocument', { ...base, id, contentType: 'page', title, content: '', parentId });
  }
  const sidebar = page.getByRole('navigation', { name: 'Main' });
  await expect(sidebar.getByRole('link', { name: 'Reading list' })).toBeVisible();
  await expect(sidebar.getByRole('link', { name: 'Not in a deck' })).toBeVisible();
  await sidebar.getByRole('button', { name: 'Expand Thesis' }).click();
  await sidebar.getByRole('button', { name: 'Expand Chapter one' }).click();
  await expect(sidebar.getByRole('link', { name: 'Sources' })).toBeVisible();
  return { page, sidebar };
}

/** Where a row's icon and its name are, across the window. */
const placed = (row: Locator) =>
  row.evaluate((row) => {
    const icon = row.querySelector('svg, [aria-hidden="true"]')!.getBoundingClientRect();
    const words = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
    while (words.nextNode()!.textContent!.trim() === '');
    const name = document.createRange();
    name.selectNodeContents(words.currentNode);
    return { left: icon.left, icon: icon.left + icon.width / 2, name: name.getBoundingClientRect().left };
  });

const middle = async (item: Locator) => {
  const box = (await item.boundingBox())!;
  return box.x + box.width / 2;
};

const rightOf = async (item: Locator) => {
  const box = (await item.boundingBox())!;
  return box.x + box.width;
};

test('every icon in the sidebar is on one line, every name on another, and the headings start where the icons do', async ({ tabs }) => {
  const { sidebar } = await openSidebar(tabs);
  const row = (name: string) => placed(sidebar.getByRole('link', { name }));
  const home = await row('Home');

  for (const name of ['Revise', 'All notes', 'Archive', 'Cells', long, 'Not in a deck', 'Thesis', 'Reading list']) {
    const { icon, name: words } = await placed(sidebar.getByRole('link', { name }).first());
    expect({ icon, words }, name).toEqual({ icon: home.icon, words: home.name });
  }
  for (const heading of ['Decks', 'Pages', 'Biology', 'Ungrouped']) {
    expect((await sidebar.getByText(heading, { exact: true }).boundingBox())!.x, heading).toBe(home.left);
  }
});

test('each level of pages steps in by the same small amount', async ({ tabs }) => {
  const { sidebar } = await openSidebar(tabs);
  const [first, second, third] = await Promise.all(['Thesis', 'Chapter one', 'Sources'].map((name) => placed(sidebar.getByRole('link', { name }))));

  const step = second!.icon - first!.icon;
  expect(step).toBeGreaterThanOrEqual(8);
  expect(step).toBeLessThanOrEqual(16);
  expect(third!.icon - second!.icon).toBe(step);
  expect([second!.name - first!.name, third!.name - second!.name]).toEqual([step, step]);
});

test('the arrows of pages are in line with the + buttons at the right, clear of a long name, and a press on one opens its page', async ({ tabs }) => {
  const { page, sidebar } = await openSidebar(tabs);
  const plus = await middle(sidebar.getByRole('button', { name: 'New deck' }));
  const button = (name: string) => sidebar.getByRole('button', { name });
  const arrows = [button('Collapse Thesis'), button('Collapse Chapter one'), button(`Expand ${long}`), button('New page')];
  for (const arrow of arrows) expect(await middle(arrow)).toBe(plus);

  const longPage = sidebar.getByRole('region', { name: 'Pages' }).getByRole('link', { name: long });
  expect(await rightOf(longPage.getByText(long))).toBeLessThanOrEqual((await button(`Expand ${long}`).boundingBox())!.x);

  await button(`Expand ${long}`).click();

  await expect(sidebar.getByRole('link', { name: 'Appendix' })).toBeVisible();
  expect(await page.evaluate(() => window.app.path())).toBe('/');
});

test('the counts end on one line, also of a closed topic, and so does the row of a page with pages inside', async ({ tabs }) => {
  const { sidebar } = await openSidebar(tabs);
  const due = (name: string) => sidebar.getByRole('link', { name }).getByText(/^1\s+due$/);
  const edge = await rightOf(due('Revise'));
  expect(await rightOf(due('Not in a deck'))).toBe(edge);
  const topic = sidebar.getByRole('button', { name: 'Biology' });
  await topic.click();
  for (const row of [sidebar.getByRole('link', { name: 'All notes' }), topic]) {
    const digits = await row.getByText('1', { exact: true }).evaluate((count) => {
      const digits = document.createRange();
      digits.selectNodeContents(count);
      return digits.getBoundingClientRect().right;
    });
    expect(digits).toBeCloseTo(edge, 0);
  }
  expect(await rightOf(sidebar.getByRole('button', { name: 'New deck' }).locator('svg'))).toBe(edge);

  expect(await rightOf(sidebar.getByRole('link', { name: 'Thesis' }))).toBe(await rightOf(sidebar.getByRole('link', { name: 'Home' })));
});

test("a press on a page's icon opens the page, however many pages it is inside", async ({ tabs }) => {
  const { page, holds, write } = await tabs.openApp('/');
  await holds();
  for (let level = 1; level <= 15; level++) {
    const parentId = level > 1 ? `p${level - 1}` : null;
    await write('createDocument', { id: `p${level}`, userId: 'alice', contentType: 'page', title: `Level ${level}`, content: '', parentId, isArchived: false });
  }
  const sidebar = page.getByRole('navigation', { name: 'Main' });
  for (let level = 1; level <= 14; level++) await sidebar.getByRole('button', { name: `Expand Level ${level}`, exact: true }).click();

  for (const level of [1, 8, 11, 12, 13, 14]) {
    await sidebar.getByRole('link', { name: `Level ${level}`, exact: true }).locator('svg').click({ timeout: 5_000 });
    await expect.poll(() => page.evaluate(() => window.app.path())).toBe(`/pages/p${level}`);
  }
});
