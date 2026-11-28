import { expect, test, type AppTab } from './fixtures';

const doc = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

const pageEditor = (tab: AppTab) => tab.page.getByRole('textbox', { name: 'Page', exact: true });

async function typeAtEnd(tab: AppTab, text: string) {
  await pageEditor(tab).click();
  await tab.page.keyboard.press('End');
  await tab.page.keyboard.type(text);
}

const storedContent = async (tab: AppTab, id: string) => (await tab.read('getDocument', 'alice', id))?.content;

test('a page keeps the last edit when its tab closes before storage saved it, still as a page v1 reads', async ({ tabs }) => {
  const a = await tabs.openApp('/pages/p1');
  await a.write('createDocument', { id: 'p1', userId: 'alice', contentType: 'page', title: 'Week 3', content: doc('ser') });
  await expect(pageEditor(a)).toHaveText('ser');
  await a.test('freeze');

  await typeAtEnd(a, ' y estar');
  await a.close();

  const b = await tabs.openApp('/pages/p1');
  await expect(pageEditor(b)).toHaveText('ser y estar');
  await expect.poll(() => storedContent(b, 'p1')).toEqual(doc('ser y estar'));
});

test('a new sub-page is created inside its page when its tab closes before storage created it', async ({ tabs }) => {
  const a = await tabs.openApp('/pages/thesis');
  await a.write('createDocument', { id: 'thesis', userId: 'alice', contentType: 'page', title: 'Thesis', content: doc('Reading') });
  await a.page.getByRole('link', { name: 'Sub-page' }).click();
  await a.holds();
  await a.test('freeze');

  await typeAtEnd(a, 'Hola');
  await expect.poll(() => a.path()).not.toBe('/pages/thesis/new');
  const id = (await a.path()).replace('/pages/', '');
  await a.close();

  const b = await tabs.openApp('/');
  await expect.poll(async () => await b.read('getDocument', 'alice', id)).toMatchObject({
    contentType: 'page',
    parentId: 'thesis',
    content: doc('Hola'),
  });
});
