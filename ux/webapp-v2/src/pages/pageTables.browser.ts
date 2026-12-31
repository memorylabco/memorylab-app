import { expect, test, type AppTab, type Tabs } from '../storage/browser/fixtures';

const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const code = (text: string) => ({ type: 'codeBlock', attrs: { language: 'markdown' }, content: [{ type: 'text', text }] });

const wars = '|War|Years|\n|:-|-:|\n|First|264|';
const table = '| War | Years |\n| --- | --- |\n| First | 264 |';

async function openPage(tabs: Tabs, ...content: unknown[]) {
  const seed = await tabs.openApp('/');
  await seed.holds();
  await seed.write('createNote', 'alice', 'n1', { title: 'Punic Wars', content: `Rome fought.\n\n${table}`, tags: [], topicId: null });
  await seed.write('createDocument', { id: 'p1', userId: 'alice', contentType: 'page', title: 'Rome', content: { type: 'doc', content }, parentId: null });
  await seed.close();
  const tab = await tabs.openApp('/pages/p1');
  await tab.holds();
  return { tab, page: tab.page, body: tab.page.getByRole('textbox', { name: 'Page', exact: true }) };
}

/** What each block of the stored page says, with a table's as its markdown. */
const stored = async (tab: AppTab) => {
  const { content } = (await tab.read('getDocument', 'alice', 'p1')) as unknown as { content: { content: { type: string; content?: { text?: string }[] }[] } };
  return content.content.map((block) => `${block.type}: ${block.content?.[0]?.text ?? ''}`);
};

test('a table in a page is edited with the keyboard and the menu, and opens again as it was left', async ({ tabs }) => {
  const { tab, page, body } = await openPage(tabs, paragraph('Rome fought.'), code(wars), paragraph('Carthage lost.'));
  await expect(body.getByRole('columnheader')).toHaveText(['War', 'Years']);

  await body.getByRole('cell', { name: 'First' }).click();
  await page.keyboard.press('Tab');
  await page.keyboard.type('264-241 BC');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Second');
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Add column right' }).click();
  await expect(body.getByRole('columnheader')).toHaveCount(3);

  await expect
    .poll(() => stored(tab))
    .toEqual(['paragraph: Rome fought.', 'codeBlock: | War |  | Years |\n| :--- | --- | ---: |\n| First |  | 264-241 BC |\n| Second |  |  |', 'paragraph: Carthage lost.']);
  await page.reload();
  await expect(body.getByRole('cell')).toHaveText(['First', '', '264-241 BC', 'Second', '', '']);
});

test('a table put in a page from the toolbar is ready to type in', async ({ tabs }) => {
  const { tab, page, body } = await openPage(tabs, paragraph('Rome fought.'));

  await body.click();
  await page.keyboard.press('End');
  await page.getByRole('button', { name: 'Insert table' }).click();
  await page.keyboard.type('War');

  await expect.poll(async () => (await stored(tab))[1]).toBe('codeBlock: | War |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |');
});

test('a table copied from a note is a table in a page', async ({ tabs }) => {
  const { tab, page, body } = await openPage(tabs, paragraph('Carthage lost.'));
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /All notes/ }).click();
  await page.getByRole('link', { name: 'Punic Wars' }).first().click();
  const note = page.getByRole('textbox', { name: 'Note', exact: true });
  await expect(note.getByRole('cell', { name: '264' })).toBeVisible();
  await note.getByText('Rome fought.').click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('ControlOrMeta+C');

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Rome' }).click();
  await body.getByText('Carthage lost.').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ControlOrMeta+V');

  await expect(body.getByRole('columnheader')).toHaveText(['War', 'Years']);
  await expect.poll(() => stored(tab)).toEqual(expect.arrayContaining(['paragraph: Carthage lost.', 'paragraph: Rome fought.', `codeBlock: ${table}`]));
});
