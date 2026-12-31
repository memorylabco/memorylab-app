import { expect, test, type AppTab, type Tabs } from '../../storage/browser/fixtures';

async function openNote(tabs: Tabs, content: string) {
  const seed = await tabs.openApp('/');
  await seed.holds();
  await seed.write('createNote', 'alice', 'n1', { title: 'Circles', content, tags: [], topicId: null });
  await seed.close();
  const tab = await tabs.openApp('/notes/n1');
  await tab.holds();
  return { tab, page: tab.page, note: tab.page.getByRole('textbox', { name: 'Note' }) };
}

const saved = async (tab: AppTab) => (await tab.read('getDocument', 'alice', 'n1'))?.content;

test('a formula is drawn, and a click in it shows its source to edit', async ({ tabs }) => {
  const { tab, page, note } = await openNote(tabs, 'The area is $\\pi r^2$ always.\n\n$$\nF = ma\n$$');
  const formulas = note.locator('.note-formula .katex-html');
  await expect(formulas).toHaveCount(2);
  await expect(note.getByText('$\\pi r^2$')).toBeHidden();

  await note.locator('.note-formula').first().click();
  await expect(formulas).toHaveCount(1);
  await expect(note.locator('p').first()).toHaveText('The area is $\\pi r^2$ always.');
  // Selecting text around formulas leaves them drawn.
  await page.keyboard.press('ControlOrMeta+a');
  await expect(formulas).toHaveCount(2);

  await note.getByText('The area is').click({ position: { x: 2, y: 8 } });
  await page.keyboard.press('Home');
  // At the pace of a key held down: the browser tells the editor where the caret went in a task of its own.
  for (let step = 0; step < 'The area is $\\pi'.length; step += 1) {
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(30);
  }
  await expect(formulas).toHaveCount(1);
  await page.keyboard.type(' + 1');

  await expect.poll(() => saved(tab)).toBe('The area is $\\pi + 1 r^2$ always.\n\n$$\nF = ma\n$$');
});

test('the arrow keys reach a formula that is alone in its paragraph', async ({ tabs }) => {
  const { tab, page, note } = await openNote(tabs, 'A\n\n$$F=ma$$\n\nB\n\n$x$\n\nC');
  const formulas = note.locator('.note-formula .katex-html');
  await expect(formulas).toHaveCount(2);
  const block = (at: number) => note.locator('p').nth(at);

  await note.getByText('A', { exact: true }).click();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(formulas).toHaveCount(1);
  await expect(block(1)).toHaveText('$$F=ma$$');
  for (const [key, shown] of [
    ['ArrowDown', 2],
    ['ArrowDown', 1],
    ['ArrowDown', 2],
    ['ArrowUp', 1],
    ['ArrowUp', 2],
    ['ArrowUp', 1],
    ['ArrowUp', 2],
  ] as const) {
    await page.keyboard.press(key);
    await expect(formulas).toHaveCount(shown);
  }

  await note.getByText('C', { exact: true }).click();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(formulas).toHaveCount(1);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('^2');
  await expect.poll(() => saved(tab)).toBe('A\n\n$$F=ma$$\n\nB\n\n$x^2$\n\nC');
});

test('KaTeX is fetched only once a note holds a formula, and money stays text', async ({ tabs }) => {
  const { page, note } = await openNote(tabs, 'From $5 to $10.');
  const fetched = () => page.evaluate(() => performance.getEntriesByType('resource').filter(({ name }) => /\/tex-[^/]*\.js/.test(name)).length);
  await expect(note).toHaveText('From $5 to $10.');
  expect(await fetched()).toBe(0);

  await note.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('$x^2$ is');
  await expect(note.locator('.note-formula .katex-html')).toHaveCount(1);
  expect(await fetched()).toBe(1);
});
