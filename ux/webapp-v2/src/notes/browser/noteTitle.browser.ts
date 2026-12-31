import type { Locator } from '@playwright/test';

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

const long =
  'Mitochondria make ATP by chemiosmosis: how the proton gradient drives ATP synthase, and why uncouplers release it as heat';
const oneWord = 'Donaudampfschifffahrtselektrizitatenhauptbetriebswerkbauunterbeamtengesellschaft';

/** How far the title's text runs past the edges of its field, across and down. */
const hidden = (title: Locator) =>
  title.evaluate((field) => ({ across: field.scrollWidth - field.clientWidth, down: field.scrollHeight - field.clientHeight }));

const showsAllOf = async (title: Locator) => {
  for (const width of [1280, 1000, 800, 600]) {
    await title.page().setViewportSize({ width, height: 800 });
    await expect.poll(() => hidden(title), { message: `at ${width} pixels` }).toEqual({ across: 0, down: 0 });
  }
};

test('a long note title shows whole at every width, while it is written and when it is opened', async ({ tabs }) => {
  const tab = await tabs.openApp('/notes/new');
  await tab.holds();
  await tab.title.click();
  const oneLine = (await tab.title.boundingBox())!.height;

  await tab.page.keyboard.type(long);
  await showsAllOf(tab.title);
  await expect.poll(() => tab.path()).not.toBe('/notes/new');
  await expect(tab.status).toHaveText(/^Saved/);

  const again = await tabs.openApp(await tab.path());
  await expect(again.title).toHaveValue(long);
  await showsAllOf(again.title);

  await again.title.fill('Short');
  await expect.poll(async () => (await again.title.boundingBox())!.height).toBe(oneLine);
  await again.title.fill(oneWord);
  await showsAllOf(again.title);
});

test('lines pasted into a title become one line, and undo takes them out', async ({ tabs }) => {
  const tab = await tabs.openApp('/notes/n1');
  await tab.write('createNote', 'alice', 'n1', { title: 'Verbs and nouns', content: 'of being\n\nin Spanish', tags: [], topicId: null });
  await tab.editor.click();
  await tab.page.keyboard.press('ControlOrMeta+a');
  await tab.page.keyboard.press('ControlOrMeta+c');

  await tab.title.click();
  await tab.title.evaluate((field: HTMLTextAreaElement) => field.setSelectionRange(6, 6));
  await tab.page.keyboard.press('ControlOrMeta+v');
  await expect(tab.title).toHaveValue('Verbs of being in Spanishand nouns');

  await tab.page.keyboard.press('ControlOrMeta+z');
  await expect(tab.title).toHaveValue('Verbs and nouns');
  await tab.page.keyboard.type('!');
  await expect(tab.title).toHaveValue('Verbs !and nouns');
});

test('a long page title shows whole at every width', async ({ tabs }) => {
  const tab = await tabs.openApp('/pages/p1');
  await tab.write('createDocument', { id: 'p1', userId: 'alice', contentType: 'page', title: long, content: { type: 'doc', content: [{ type: 'paragraph' }] } });

  const title = tab.page.getByRole('textbox', { name: 'Page title' });
  await expect(title).toHaveValue(long);
  await showsAllOf(title);
});

test('a page title keeps a row of its own beside Study AI in a narrow window', async ({ tabs }) => {
  const tab = await tabs.openApp('/pages/p1');
  await tab.write('createDocument', { id: 'p1', userId: 'alice', contentType: 'page', title: 'Week 3', content: { type: 'doc', content: [{ type: 'paragraph' }] } });
  await tab.page.setViewportSize({ width: 960, height: 800 });
  await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
  await expect(tab.page.getByRole('complementary', { name: 'Study AI' })).toBeVisible();

  const title = (await tab.page.getByRole('textbox', { name: 'Page title' }).boundingBox())!;
  const subPage = (await tab.page.getByRole('main').getByRole('link', { name: 'Sub-page' }).boundingBox())!;

  expect(subPage.y).toBeGreaterThanOrEqual(title.y + title.height);
});
