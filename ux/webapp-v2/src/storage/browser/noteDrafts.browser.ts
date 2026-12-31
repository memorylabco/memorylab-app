import { expect, test, type AppTab } from './fixtures';

const verbs = { title: 'Verbs', content: 'ser', tags: [], topicId: null };

async function openNote(open: () => Promise<AppTab>, user = 'alice') {
  const tab = await open();
  await tab.write('createNote', user, 'n1', verbs);
  await expect(tab.editor).toHaveText('ser');
  return tab;
}

async function typeAtEnd(tab: AppTab, text: string) {
  await tab.editor.click();
  await tab.page.keyboard.press('End');
  await tab.page.keyboard.type(text);
}

const drafts = (tab: AppTab) =>
  tab.page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('memorylab-draft')));

test('a note keeps every character typed when its tab closes at once', async ({ tabs }) => {
  const a = await openNote(() => tabs.openApp('/notes/n1'));

  await typeAtEnd(a, ' y estar');
  await a.close();

  const b = await tabs.openApp('/notes/n1');
  await expect(b.editor).toHaveText('ser y estar');
});

test('a note keeps the last edit when its tab closes before storage saved it', async ({ tabs }) => {
  const a = await openNote(() => tabs.openApp('/notes/n1'));
  await a.test('freeze');

  await typeAtEnd(a, ' y estar');
  await a.close();

  const b = await tabs.openApp('/notes/n1');
  await expect(b.editor).toHaveText('ser y estar');
  await expect.poll(async () => (await b.read('getDocument', 'alice', 'n1'))?.content).toBe('ser y estar');
});

test('a new note is created with its text when its tab closes before storage created it', async ({ tabs }) => {
  const a = await tabs.openApp('/notes/new');
  await a.holds();
  await expect(a.editor).toBeVisible();
  await a.test('freeze');

  await typeAtEnd(a, 'Hola');
  await expect.poll(() => a.path()).not.toBe('/notes/new');
  const id = (await a.path()).replace('/notes/', '');
  await a.close();

  const b = await tabs.openApp('/');
  await expect.poll(async () => (await b.read('getDocument', 'alice', id))?.content).toBe('Hola');
});

test('a new note started in a deck is created in it when its tab closes before storage created it', async ({ tabs }) => {
  const a = await tabs.openApp('/notes/new?deck=cells');
  await a.holds();
  await expect(a.editor).toBeVisible();
  await a.test('freeze');

  await typeAtEnd(a, 'Hola');
  await expect.poll(() => a.path()).not.toBe('/notes/new');
  const id = (await a.path()).replace('/notes/', '');
  await a.close();

  const b = await tabs.openApp('/');
  await expect.poll(async () => (await b.read('getDocument', 'alice', id))?.topicId).toBe('cells');
});

test('a tab still open saves the last edit of a tab that closed before storage saved it', async ({ tabs }) => {
  const b = await tabs.openApp('/');
  await b.holds();
  const a = await openNote(() => tabs.openApp('/notes/n1', { hidden: true }));
  await a.test('freeze');

  await typeAtEnd(a, ' y estar');
  await a.close();

  await expect.poll(async () => (await b.read('getDocument', 'alice', 'n1'))?.content).toBe('ser y estar');
});

test("a note opened while another tab is still saving a closed tab's last edit opens with that edit", async ({ tabs }) => {
  const elsewhere = await tabs.open();
  await elsewhere.holds();
  const a = await openNote(() => tabs.openApp('/notes/n1', { hidden: true }));
  await a.test('freeze');
  await typeAtEnd(a, ' y estar');
  await a.close();

  // The tab that takes up the closed tab's edit can't save it until another tab holds the database.
  await elsewhere.test('stall');
  await tabs.openApp('/', { hidden: true });
  await expect.poll(async () => (await elsewhere.test('status')).requestsIgnored).toBeGreaterThan(0);
  const b = await tabs.openApp('/notes/n1');

  await expect(b.editor).toHaveText('ser y estar');
});

test('a note deleted elsewhere stays deleted when a tab closed with an unsaved edit to it', async ({ tabs }) => {
  const elsewhere = await tabs.open();
  await elsewhere.holds();
  const a = await openNote(() => tabs.openApp('/notes/n1', { hidden: true }));
  await a.test('freeze');
  await typeAtEnd(a, ' y estar');
  await a.close();

  await elsewhere.write('deleteDocument', 'alice', 'n1');
  const b = await tabs.openApp('/notes/n1');

  await expect.poll(() => drafts(b)).toEqual([]);
  expect(await b.read('getDocument', 'alice', 'n1')).toBeUndefined();
  expect(await b.read('allNotes', 'alice')).toEqual([]);
});

test("one user's unsaved edit is not saved for the next user to sign in, and is kept for its own", async ({ tabs }) => {
  const a = await openNote(() => tabs.openApp('/notes/n1'));
  await a.test('freeze');
  await typeAtEnd(a, ' y estar');
  await a.close();

  const bob = await tabs.openApp('/notes/n1', { user: 'bob' });
  const alice = await tabs.openApp('/notes/n1', { hidden: true });

  await expect(alice.editor).toHaveText('ser y estar');
  expect(await bob.read('allNotes', 'bob')).toEqual([]);
  await expect(bob.editor).toHaveCount(0);
});
