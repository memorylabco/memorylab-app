import { expect, test } from '../../storage/browser/fixtures';

const longTitle = 'X'.repeat(180);

for (const width of [1280, 390]) {
  test(`a toast naming a long unbroken title keeps its Undo inside a ${width} px window`, async ({ tabs }) => {
    const seeder = await tabs.openApp('/');
    await seeder.holds();
    await seeder.write('createNote', 'alice', 'n1', { title: 'Mitochondria', content: 'The powerhouse of the cell.', tags: [], topicId: null });
    await seeder.write('createNote', 'alice', 'n2', { title: longTitle, content: 'A long title.', tags: [], topicId: null });
    await seeder.write('saveConnection', 'alice', { fromNoteId: 'n1', toNoteId: 'n2' });
    const { page } = await tabs.openApp('/notes/n1');
    await page.setViewportSize({ width, height: 800 });

    await page.getByRole('button', { name: `Remove connection to ${longTitle}` }).click();

    const undo = page.getByRole('button', { name: 'Undo' });
    await expect(undo).toBeVisible();
    await expect
      .poll(async () => {
        const box = (await undo.boundingBox())!;
        return box.x >= 0 && box.x + box.width <= width;
      }, 'Undo is inside the window')
      .toBe(true);
  });
}
