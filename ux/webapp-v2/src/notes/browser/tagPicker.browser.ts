import { expect, test } from '../../storage/browser/fixtures';

test('a long new tag leaves the + beside Create tag at its size, and its text inside the picker', async ({ tabs }) => {
  const seed = await tabs.openApp('/');
  await seed.holds();
  await seed.write('createNote', 'alice', 'n1', { title: 'Mitochondria', content: 'The powerhouse of the cell.', tags: [], topicId: null });
  await seed.close();
  const tab = await tabs.openApp('/notes/n1');
  await tab.page.setViewportSize({ width: 1280, height: 800 });

  await tab.page.getByRole('complementary', { name: 'Note details' }).getByRole('button', { name: 'Add tag' }).click();
  const picker = tab.page.getByRole('dialog', { name: 'Add tag' });
  await picker.getByRole('combobox').fill('x'.repeat(60));

  const create = picker.getByRole('option', { name: /^Create tag/ });
  await expect(create).toBeVisible();
  // The picker opens with a small change of scale.
  await picker.evaluate((element) => Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished)));
  const plus = (await create.locator('svg').boundingBox())!;
  expect(plus.width).toBe(16);
  const option = (await create.boundingBox())!;
  const box = (await picker.boundingBox())!;
  expect(option.x + option.width).toBeLessThanOrEqual(box.x + box.width);
  // None of its text runs past the option's edge.
  expect(await create.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
});
