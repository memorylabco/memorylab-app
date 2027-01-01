import { expect, test } from '../../storage/browser/fixtures';

test('an arrow key pressed just after the click that opens a note to typing moves the caret, on a busy computer', async ({ tabs }) => {
  const seed = await tabs.openApp('/');
  await seed.holds();
  await seed.write('createNote', 'alice', 'n1', { title: 'Counting', content: 'first line\n\nfirst line\n\nfirst line', tags: [], topicId: null });
  await seed.close();
  const { page } = await tabs.openApp('/notes/n1');
  const note = page.getByRole('textbox', { name: 'Note', exact: true });
  const lines = note.getByRole('paragraph');
  const first = (await lines.first().boundingBox())!;
  // ProseMirror looks at the caret 20 ms after taking the focus. Held back, as on a busy computer, that comes straight
  // after the key has moved the caret, and before the browser says so. The key can also come between two such timers.
  await page.evaluate(() => {
    const later = window.setTimeout;
    const held: (() => void)[] = [];
    window.setTimeout = ((run: () => void, ms?: number, ...args: unknown[]) => (ms === 20 ? held.push(run) : later(run, ms, ...args))) as typeof setTimeout;
    window.addEventListener(
      'keydown',
      () => {
        window.setTimeout = later;
        // A message comes before any timer does.
        const next = new MessageChannel();
        const last = held.pop();
        held.forEach((run) => run());
        next.port1.onmessage = () => last?.();
        next.port2.postMessage(null);
      },
      { once: true, capture: true },
    );
  });

  await page.mouse.move(first.x + first.width - 4, first.y + first.height / 2);
  await page.mouse.down();
  await page.mouse.up();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.type('!');

  await expect(lines).toHaveText(['first line', 'first line!', 'first line']);
});

for (const [opening, content] of [
  ['a formula in a block', '$$\na + b\n$$\n\nnext\n\nEnd'],
  ['a formula in a line', '$\\frac{a}{b}$ first\n\nnext\n\nEnd'],
  ['a formula in a list', '- $$\na + b\n$$\n\nnext\n\nEnd'],
] as const) {
  test(`what is typed after the first click in a note that starts with ${opening} goes where the click was`, async ({ tabs }) => {
    const seed = await tabs.openApp('/');
    await seed.holds();
    await seed.write('createNote', 'alice', 'n1', { title: 'Sums', content, tags: [], topicId: null });
    await seed.close();
    const tab = await tabs.openApp('/notes/n1');
    await tab.holds();
    const note = tab.page.getByRole('textbox', { name: 'Note', exact: true });
    const drawn = note.locator('.note-formula .katex-html');
    await expect(drawn).toHaveCount(1);

    await note.getByText('End', { exact: true }).click();
    await tab.page.keyboard.type(' typed');

    await expect(note.getByText('End')).toHaveText('End typed');
    await expect(drawn).toHaveCount(1);
    await expect.poll(async () => (await tab.read('getDocument', 'alice', 'n1'))?.content).toBe(`${content} typed`);
    await note.locator('.note-formula').click();
    await expect(drawn).toHaveCount(0);
  });
}

test('a click back in a note, whose caret was left in a formula, puts the caret where the click was', async ({ tabs }) => {
  const seed = await tabs.openApp('/');
  await seed.holds();
  await seed.write('createNote', 'alice', 'n1', { title: 'Sums', content: 'Start\n\n$$\na + b\n$$\n\nEnd', tags: [], topicId: null });
  await seed.close();
  const { page } = await tabs.openApp('/notes/n1');
  const note = page.getByRole('textbox', { name: 'Note', exact: true });
  const drawn = note.locator('.note-formula .katex-html');
  await note.locator('.note-formula').click();
  await expect(drawn).toHaveCount(0);
  await page.getByRole('textbox', { name: 'Title' }).click();
  await expect(drawn).toHaveCount(1);

  await note.getByText('End', { exact: true }).click();
  await page.keyboard.type(' typed');

  await expect(note.getByText('End')).toHaveText('End typed');
  await expect(drawn).toHaveCount(1);
});
