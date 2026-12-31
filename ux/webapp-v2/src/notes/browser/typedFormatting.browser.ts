import { expect, test, type Tabs } from '../../storage/browser/fixtures';

async function openNote(tabs: Tabs) {
  const seed = await tabs.openApp('/');
  await seed.holds();
  await seed.write('createNote', 'alice', 'n1', { title: 'Sums', content: '', tags: [], topicId: null });
  await seed.close();
  const tab = await tabs.openApp('/notes/n1');
  await tab.holds();
  const note = tab.page.getByRole('textbox', { name: 'Note' });
  await note.click();
  return { page: tab.page, note, line: note.locator('p').first() };
}

test('a sum typed in a note keeps every character', async ({ tabs }) => {
  const { page, note, line } = await openNote(tabs);
  await page.keyboard.type('5 * 3 = 15 and 2 * 4 = 8, _snake_case and int *p,*q;');

  await expect(line).toHaveText('5 * 3 = 15 and 2 * 4 = 8, _snake_case and int *p,*q;');
  await expect(note.locator('em, strong')).toHaveCount(0);
});

test('formatting typed in a note comes back as typed on undo', async ({ tabs }) => {
  const { page, note, line } = await openNote(tabs);
  await page.keyboard.type('Some *word*');
  await expect(note.locator('em')).toHaveText('word');

  await page.keyboard.press('ControlOrMeta+z');

  await expect(line).toHaveText('Some *word*');
  await expect(note.locator('em')).toHaveCount(0);
});

test('text an input method finishes in the next paragraph leaves the one before alone', async ({ tabs, browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium can be driven to compose text');
  const { page, note } = await openNote(tabs);
  await page.keyboard.type('_word_');
  await page.keyboard.press('Enter');

  const client = await page.context().newCDPSession(page);
  await client.send('Input.imeSetComposition', { text: '東京', selectionStart: 2, selectionEnd: 2 });
  await client.send('Input.insertText', { text: '東京' });

  await expect(note.locator('p')).toHaveText(['word', '東京']);
  await expect(note.locator('em')).toHaveText('word');
});

test('a name an input method finishes after an underscore keeps its underscores', async ({ tabs, browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium can be driven to compose text');
  const { page, note, line } = await openNote(tabs);
  await page.keyboard.type('Call _snake_');
  await expect(note.locator('em')).toHaveText('snake');

  const client = await page.context().newCDPSession(page);
  await client.send('Input.imeSetComposition', { text: 'case', selectionStart: 4, selectionEnd: 4 });
  await client.send('Input.insertText', { text: 'case' });

  await expect(line).toHaveText('Call _snake_case');
  await expect(note.locator('em')).toHaveCount(0);
});
