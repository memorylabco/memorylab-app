import { expect, test, type AppTab } from './fixtures';

const verbs = { title: 'Verbs', content: 'ser', tags: [], topicId: null };

async function openTwo(tabs: { openApp(path: string, options?: { hidden?: boolean }): Promise<AppTab> }) {
  const a = await tabs.openApp('/notes/n1');
  await a.holds();
  await a.write('createNote', 'alice', 'n1', verbs);
  const b = await tabs.openApp('/notes/n1', { hidden: true });
  await expect(a.editor).toHaveText('ser');
  await expect(b.editor).toHaveText('ser');
  return { a, b };
}

async function typeAtEnd(tab: AppTab, text: string) {
  await tab.editor.click();
  await tab.page.keyboard.press('End');
  await tab.page.keyboard.type(text);
}

test("an edit saved in one tab shows in the other tab's open note, leaving its caret where it was", async ({ tabs }) => {
  const { a, b } = await openTwo(tabs);
  await b.editor.click();
  // Home doesn't move the caret on a Mac, and a click can land anywhere in the line.
  for (const _ of 'ser and more') await b.page.keyboard.press('ArrowLeft');
  await expect.poll(() => b.page.evaluate(() => getSelection()?.anchorOffset)).toBe(0);

  await typeAtEnd(a, ' y estar');
  await expect(a.status).toHaveText('Saved');

  await expect(b.editor).toHaveText('ser y estar');
  await b.page.keyboard.type('Ya ');
  await expect.poll(async () => (await a.read('getDocument', 'alice', 'n1'))?.content, { timeout: 10_000 }).toBe('Ya ser y estar');
  await expect(a.editor).toHaveText('Ya ser y estar');
});

test('when both tabs edit the note, the second to save keeps its edit unsaved and offers both versions', async ({ tabs }) => {
  const { a, b } = await openTwo(tabs);
  // b's save waits in its worker until a's edit is stored.
  await b.test('freeze');
  await typeAtEnd(b, '!');
  await typeAtEnd(a, ' y estar');
  await expect(a.status).toHaveText('Saved');

  await b.test('thaw');

  await expect(b.page.getByRole('alert')).toContainText('This note was changed somewhere else while you were editing it.');
  await expect(b.editor).toHaveText('ser!');
  expect((await a.read('getDocument', 'alice', 'n1'))?.content).toBe('ser y estar');
  await b.page.getByText('See the other version').click();
  await expect(b.page.getByRole('group', { name: 'The other version' })).toContainText('ser y estar');

  await b.page.getByRole('button', { name: 'Keep my version' }).click();

  await expect.poll(async () => (await a.read('getDocument', 'alice', 'n1'))?.content).toBe('ser!');
  await expect(a.editor).toHaveText('ser!');
});

test('a tab closed with an edit the other tab had written over offers both versions when the note opens again', async ({ tabs }) => {
  const { a, b } = await openTwo(tabs);
  await b.test('freeze');
  await typeAtEnd(b, '!');
  await typeAtEnd(a, ' y estar');
  await expect(a.status).toHaveText('Saved');
  await b.close();

  const c = await tabs.openApp('/notes/n1', { hidden: true });

  await expect(c.page.getByRole('alert')).toContainText('This note was changed somewhere else while you were editing it.');
  await expect(c.editor).toHaveText('ser!');
  await c.page.getByRole('button', { name: 'Use the other version' }).click();
  await expect(c.editor).toHaveText('ser y estar');
  expect((await a.read('getDocument', 'alice', 'n1'))?.content).toBe('ser y estar');
});

test('a draft taken up by a tab that can\'t store drafts is still offered when the note opens again', async ({ tabs }) => {
  const { a, b } = await openTwo(tabs);
  await b.test('freeze');
  await typeAtEnd(b, '!');
  await typeAtEnd(a, ' y estar');
  await expect(a.status).toHaveText('Saved');
  await b.close();
  const full = await tabs.openApp('/notes/n1', { hidden: true, draftsFull: true });
  await expect(full.editor).toHaveText('ser!');
  await full.close();

  const c = await tabs.openApp('/notes/n1', { hidden: true });

  await expect(c.page.getByRole('alert')).toContainText('This note was changed somewhere else while you were editing it.');
  await expect(c.editor).toHaveText('ser!');
});

test("a draft taken up by a tab that can't store drafts isn't offered again once that tab used the other version", async ({ tabs }) => {
  const { a, b } = await openTwo(tabs);
  await b.test('freeze');
  await typeAtEnd(b, '!');
  await typeAtEnd(a, ' y estar');
  await expect(a.status).toHaveText('Saved');
  await b.close();
  const full = await tabs.openApp('/notes/n1', { hidden: true, draftsFull: true });
  await full.page.getByRole('button', { name: 'Use the other version' }).click();
  await expect(full.editor).toHaveText('ser y estar');
  await full.close();

  const c = await tabs.openApp('/notes/n1', { hidden: true });

  await expect(c.editor).toHaveText('ser y estar');
  await expect(c.page.getByRole('alert')).toHaveCount(0);
});
