import { expect, test } from '../../storage/browser/fixtures';

const lines = Array.from({ length: 80 }, (_, n) => `Line ${n + 1}`);

test('what is typed after the first click in the Edit note panel goes where the click was, on a busy computer', async ({ tabs }) => {
  const seed = await tabs.openApp('/');
  await seed.holds();
  await seed.write('createNote', 'alice', 'long', { title: 'Long', content: lines.join('\n\n'), tags: [], topicId: null });
  await seed.close();
  const { page } = await tabs.openApp('/revision/session?notes=long');
  await page.getByRole('button', { name: 'Edit note' }).click();
  const note = page.getByRole('textbox', { name: 'Note', exact: true });
  await expect(note).toContainText('Line 80');
  // The page stays busy as the editor takes the focus, so what the browser says next about the caret comes late.
  await page.evaluate(() =>
    document.addEventListener('focusin', ({ target }) => {
      if (!(target as Element).matches('.ProseMirror')) return;
      const until = performance.now() + 100;
      while (performance.now() < until);
    }),
  );

  await note.getByText('Line 80', { exact: true }).click();
  await page.keyboard.type(' mine');

  await expect(note.getByText(/mine/)).toHaveText('Line 80 mine');
});

test('what is typed after the first click in the Edit note panel of a note that starts with a formula goes where the click was', async ({ tabs }) => {
  const seed = await tabs.openApp('/');
  await seed.holds();
  await seed.write('createNote', 'alice', 'sums', { title: 'Sums', content: '$$\na + b\n$$\n\nEnd', tags: [], topicId: null });
  await seed.close();
  const { page } = await tabs.openApp('/revision/session?notes=sums');
  await page.getByRole('button', { name: 'Edit note' }).click();
  const note = page.getByRole('textbox', { name: 'Note', exact: true });
  const drawn = note.locator('.note-formula .katex-html');
  await expect(drawn).toHaveCount(1);

  await note.getByText('End', { exact: true }).click();
  await page.keyboard.type(' typed');

  await expect(note.getByText('End')).toHaveText('End typed');
  await expect(drawn).toHaveCount(1);
});
