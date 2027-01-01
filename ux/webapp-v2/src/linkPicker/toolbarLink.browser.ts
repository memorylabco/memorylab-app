import { expect, test } from '../storage/browser/fixtures';

test('Link a note keeps what is selected, and puts the link chosen after it', async ({ tabs }) => {
  const seed = await tabs.openApp('/');
  await seed.holds();
  await seed.write('createNote', 'alice', 'krebs', { title: 'Krebs cycle', content: 'Turns.', tags: [], topicId: null });
  await seed.write('createNote', 'alice', 'n1', { title: 'Respiration', content: 'First **bold** part.\n\nSecond part.', tags: [], topicId: null });
  await seed.close();
  const tab = await tabs.openApp('/notes/n1');
  await tab.holds();
  const { page } = tab;
  const note = page.getByRole('textbox', { name: 'Note', exact: true });
  await note.getByText('Second part.').click();
  await page.keyboard.press('ControlOrMeta+A');

  await page.getByRole('button', { name: 'Link a note' }).click();
  await page.keyboard.type('krebs');
  await expect(page.getByRole('listbox', { name: 'Link a note' }).getByRole('group', { name: 'Title matches' })).toBeVisible();
  await page.keyboard.press('Enter');

  await expect
    .poll(async () => (await tab.read('getDocument', 'alice', 'n1'))?.content)
    .toBe('First **bold** part.\n\nSecond part.[[krebs|Krebs cycle]]');
});

test('a paragraph selected with Shift and Down is searched for', async ({ tabs }) => {
  const seed = await tabs.openApp('/');
  await seed.holds();
  await seed.write('createNote', 'alice', 'krebs', { title: 'Krebs cycle', content: 'Turns.', tags: [], topicId: null });
  await seed.write('createNote', 'alice', 'n1', { title: 'Respiration', content: 'Krebs\n\nSecond part.', tags: [], topicId: null });
  await seed.close();
  const tab = await tabs.openApp('/notes/n1');
  await tab.holds();
  const { page } = tab;
  await page.getByRole('textbox', { name: 'Note', exact: true }).getByText('Krebs').click({ position: { x: 1, y: 8 } });
  await page.keyboard.press('Shift+ArrowDown');
  await expect.poll(() => page.evaluate(() => getSelection()!.toString().trim())).toBe('Krebs');

  await page.getByRole('button', { name: 'Link a note' }).click();
  await expect(page.getByRole('listbox', { name: 'Link a note' }).getByRole('group', { name: 'Title matches' })).toBeVisible();
  await page.keyboard.press('Enter');

  await expect.poll(async () => (await tab.read('getDocument', 'alice', 'n1'))?.content).toBe('[[krebs|Krebs cycle]]\n\nSecond part.');
});
