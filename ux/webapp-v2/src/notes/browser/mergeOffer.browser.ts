import { expect, test } from '../../storage/browser/fixtures';

test('merging a note into the older note it repeats saves both notes’ text there in the browser’s storage', async ({ tabs }) => {
  const seed = await tabs.openApp('/');
  await seed.holds();
  await seed.write('createNote', 'alice', 'older', { title: 'Spaced repetition', content: 'Reviews spread out over time.', tags: ['memory'], topicId: null });
  await seed.write('createNote', 'alice', 'newer', { title: 'Spacing effect', content: 'Spreading reviews out beats cramming.', tags: ['study'], topicId: null });
  await seed.write('saveConnection', 'alice', { fromNoteId: 'newer', toNoteId: 'older', relation: 'sameIdea', madeBy: 'ai', state: 'toMerge' });
  await seed.close();
  const tab = await tabs.openApp('/notes/newer');
  await tab.holds();

  await tab.page.getByRole('group', { name: 'Merge with Spaced repetition?' }).getByRole('button', { name: 'Merge' }).click();
  await tab.page.getByRole('dialog', { name: 'Merge into Spaced repetition?' }).getByRole('button', { name: 'Merge notes' }).click();

  await expect.poll(() => tab.path()).toBe('/notes/older');
  await expect(tab.title).toHaveValue('Spaced repetition');
  expect(await tab.read('getDocument', 'alice', 'newer')).toBeUndefined();
  expect(await tab.read('getDocument', 'alice', 'older')).toMatchObject({
    content: 'Reviews spread out over time.\n\nSpacing effect\n\nSpreading reviews out beats cramming.',
    tags: ['memory', 'study'],
  });
});
