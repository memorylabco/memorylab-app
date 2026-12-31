import { expect, test, type AppTab } from '../../storage/browser/fixtures';

const newNote = (tab: AppTab) => tab.page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'New note' });

const opening: [string, (tab: AppTab) => Promise<void>][] = [
  ['N', (tab) => tab.page.keyboard.press('n')],
  ['the New note button', (tab) => newNote(tab).click()],
];

for (const [name, open] of opening) {
  test(`a new note opened with ${name} takes a title, then its text after Enter`, async ({ tabs }) => {
    const tab = await tabs.openApp('/');
    await tab.holds();
    await expect(newNote(tab)).toBeVisible({ timeout: 15_000 });

    await open(tab);
    await expect(tab.title).toBeFocused();
    await tab.page.keyboard.type('Krebs cycle\nMakes ATP');

    await expect(tab.title).toHaveValue('Krebs cycle');
    await expect(tab.editor).toHaveText('Makes ATP');
  });
}

test('Enter in the title of a saved note goes to the start of its text', async ({ tabs }) => {
  const tab = await tabs.openApp('/notes/n1');
  await tab.write('createNote', 'alice', 'n1', { title: 'Verbs', content: '- ser\n- estar', tags: [], topicId: null });
  await expect(tab.editor).toContainText('estar');
  expect(await tab.page.evaluate(() => document.activeElement === document.body)).toBe(true);

  await tab.title.click();
  await tab.page.keyboard.type('\nTo be: ');

  await expect(tab.editor.getByRole('listitem').first()).toHaveText('To be: ser');
});
