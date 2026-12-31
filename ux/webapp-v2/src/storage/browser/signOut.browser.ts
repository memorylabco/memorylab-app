import { expect, test, type AppTab, type Status, type Tabs } from './fixtures';

const verbs = { title: 'Verbs', content: 'ser', tags: [], topicId: null };

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A tab signed in as alice, once its first sync has finished. */
async function signedIn(tabs: Tabs, path = '/') {
  const a = await tabs.openApp(path, { token: 'token-a' });
  await a.holds();
  await expect.poll(async () => (await a.read('syncStatus', 'alice')).finished).toBe(true);
  return a;
}

async function typeAtEnd(tab: AppTab, text: string) {
  await tab.editor.click();
  await tab.page.keyboard.press('End');
  await tab.page.keyboard.type(text);
}

/** A hidden tab whose new note's first save waits in its worker, so the note is only a draft. */
async function draftingTab(tabs: Tabs) {
  const b = await tabs.openApp('/notes/new', { hidden: true, token: 'token-b' });
  await expect(b.editor).toBeVisible();
  await b.test('freeze');
  await typeAtEnd(b, 'Hola');
  await expect.poll(() => b.drafts()).toHaveLength(1);
  return b;
}

test.beforeEach(({ api }) => api.accept('token-a', 'token-b'));

test('sign-out waits for a push already sent before it deletes the account here', async ({ api, tabs }) => {
  const a = await signedIn(tabs);
  api.step();
  await a.write('createNote', 'alice', 'n1', verbs);
  await expect.poll(() => api.waiting()).toBe(1);

  await a.fire('out', 'signOut');
  await wait(500);

  expect(await a.outcome('out')).toMatchObject({ settled: false });
  expect((await a.read('allNotes', 'alice')).map((note) => note.id)).toEqual(['n1']);
  api.flow();
  expect(await a.settled('out')).toMatchObject({ ok: true });
  expect(api.server.get('n1')?.title).toBe('Verbs');
  expect(await a.read('allNotes', 'alice')).toEqual([]);
  await expect.poll(() => a.path()).toBe('/login');
});

test('"Send them, then sign out" waits for the connection to come back, then signs out once every edit is on the server', async ({
  api,
  tabs,
}) => {
  const a = await signedIn(tabs);
  api.offline = true;
  await a.write('createNote', 'alice', 'n1', verbs);
  await expect.poll(() => a.unsent()).toBe(1);

  await a.fire('out', 'sendThenSignOut');
  await wait(1000);
  expect(await a.outcome('out')).toMatchObject({ settled: false });
  expect(await a.read('allNotes', 'alice')).toHaveLength(1);
  expect(await a.path()).toBe('/');

  api.offline = false;
  await a.online();

  expect(await a.settled('out')).toMatchObject({ ok: true });
  expect(api.server.get('n1')?.title).toBe('Verbs');
  expect(await a.read('allNotes', 'alice')).toEqual([]);
  await expect.poll(() => a.path()).toBe('/login');
});

test('"Send them, then sign out" given up while waiting leaves the account signed in, and its edits still go', async ({
  api,
  tabs,
}) => {
  const a = await signedIn(tabs);
  api.offline = true;
  await a.write('createNote', 'alice', 'n1', verbs);
  await expect.poll(() => a.unsent()).toBe(1);
  await a.fire('out', 'sendThenSignOut');

  await a.cancel('out');

  expect(await a.settled('out')).toMatchObject({ ok: false });
  api.offline = false;
  await a.online();
  await expect.poll(() => api.server.get('n1')?.title).toBe('Verbs');
  await wait(500);
  expect(await a.read('allNotes', 'alice')).toHaveLength(1);
  expect(await a.path()).toBe('/');
});

test('"Send them, then sign out" with nothing unsent signs out without waiting for a pull under way', async ({ api, tabs }) => {
  const a = await signedIn(tabs);
  api.step();
  await a.online();
  await expect.poll(() => api.waiting()).toBe(1);

  await a.fire('out', 'sendThenSignOut');

  expect(await a.settled('out', 5_000)).toMatchObject({ ok: true });
  expect(api.waiting()).toBe(1);
  expect(await a.read('allNotes', 'alice')).toEqual([]);
});

test('"Sign out anyway" deletes unsent edits, and leaves nothing of the account in the browser', async ({ api, tabs }) => {
  const a = await signedIn(tabs);
  await a.write('createNote', 'alice', 'sent', verbs);
  await expect.poll(async () => (await a.read('syncStatus', 'alice')).unsent).toBe(0);
  api.offline = true;
  await a.write('createNote', 'alice', 'unsent', { ...verbs, title: 'Unsent' });
  await a.write('saveAgentCheckpoint', 'alice', { threadId: 't1', namespace: 'quiz:1', checkpointId: 'cp-1', checkpoint: '{}', metadata: '{}' });
  await a.write('saveAgentCheckpointWrites', 'alice', [
    { threadId: 't1', checkpointId: 'cp-1', taskId: 'task', idx: 0, channel: 'messages', type: 'json', value: '[1]' },
  ]);
  await draftingTab(tabs);
  await expect.poll(() => a.unsent()).toBe(1);
  expect(await a.read('syncCheckpoint', 'alice')).toBeDefined();

  await a.fire('out', 'signOut');

  expect(await a.settled('out')).toMatchObject({ ok: true });
  expect(await a.read('allNotes', 'alice')).toEqual([]);
  expect(await a.read('getDocument', 'alice', 'unsent')).toBeUndefined();
  expect(await a.read('syncCheckpoint', 'alice')).toBeUndefined();
  expect(await a.read('agentCheckpoint', 'alice', 't1', 'quiz:1')).toBeUndefined();
  expect(await a.read('agentCheckpointWrites', 'alice', 't1', 'cp-1')).toEqual([]);
  expect(await a.read('syncStatus', 'alice')).toEqual({ received: 0, finished: false, unsent: 0, failing: false });
  await expect.poll(() => a.drafts()).toEqual([]);
});

test('signing out in one tab signs out every tab, and a write another tab sends afterwards brings nothing back', async ({
  tabs,
}) => {
  const a = await signedIn(tabs);
  await a.write('createNote', 'alice', 'n1', verbs);
  const b = await draftingTab(tabs);

  await a.fire('out', 'signOut');
  expect(await a.settled('out')).toMatchObject({ ok: true });
  await b.test('thaw');

  await expect.poll(() => b.path()).toBe('/login');
  await expect.poll(() => a.path()).toBe('/login');
  await wait(1000);
  expect(await a.read('allNotes', 'alice')).toEqual([]);
  await expect.poll(() => b.drafts()).toEqual([]);
});

test('a sign-in another tab sent before the sign-out, answered only after it, lets no write in', async ({ tabs }) => {
  const a = await signedIn(tabs);
  await a.test('stall');
  const b = await tabs.openApp('/', { hidden: true, token: 'token-b' });
  await expect.poll(async () => ((await a.test('status')) as Status).requestsIgnored).toBeGreaterThan(0);

  await a.fire('out', 'signOut');
  expect(await a.settled('out')).toMatchObject({ ok: true });
  await a.close();
  await b.holds();
  // The new holder answers the calls it had waiting once it has opened the database.
  await wait(1000);

  await expect(b.write('createNote', 'alice', 'late', verbs)).rejects.toThrow('This account is signed out in this browser.');
  expect(await b.read('allNotes', 'alice')).toEqual([]);
});

test('deleting the account waits for a push already sent, deletes it on the server, then signs out', async ({ api, tabs }) => {
  const a = await signedIn(tabs);
  api.step();
  await a.write('createNote', 'alice', 'n1', verbs);
  await expect.poll(() => api.waiting()).toBe(1);

  await a.fire('delete', 'deleteAccount');
  await wait(500);
  expect(api.received.map((request) => request.path)).not.toContain('/account/delete');
  api.flow();

  expect(await a.settled('delete')).toMatchObject({ ok: true });
  const paths = api.received.map((request) => request.path);
  expect(paths.indexOf('/account/delete')).toBeGreaterThan(paths.lastIndexOf('/sync/push'));
  expect(api.server.get('n1')).toBeUndefined();
  expect(await a.read('allNotes', 'alice')).toEqual([]);
  await expect.poll(() => a.path()).toBe('/login');
});

for (const action of ['signOut', 'deleteAccount'] as const) {
  test(`${action} gives up on a push the server never answers, then finishes`, async ({ api, tabs }) => {
    const a = await tabs.openApp('/', { token: 'token-a', lastRequestWaitMs: 1000 });
    await a.holds();
    await expect.poll(async () => (await a.read('syncStatus', 'alice')).finished).toBe(true);
    api.neverAnswer('/sync/push');
    await a.write('createNote', 'alice', 'n1', verbs);
    await expect.poll(() => api.received.map((request) => request.path)).toContain('/sync/push');

    await a.fire(action, action);

    expect(await a.settled(action)).toMatchObject({ ok: true });
    expect(await a.read('allNotes', 'alice')).toEqual([]);
    await expect.poll(() => a.path()).toBe('/login');
  });
}

test('a tab signed in while the server deletes the account can write nothing for it', async ({ api, tabs }) => {
  const a = await signedIn(tabs);
  api.step();
  await a.fire('delete', 'deleteAccount');
  await expect.poll(() => api.received.at(-1)?.path).toBe('/account/delete');

  const b = await tabs.openApp('/', { hidden: true, token: 'token-b' });
  await wait(500);

  await expect(b.write('createNote', 'alice', 'n1', verbs)).rejects.toThrow('This account is signed out in this browser.');
  api.flow();
  expect(await a.settled('delete')).toMatchObject({ ok: true });
  expect(api.server.get('n1')).toBeUndefined();
});

test("one tab's failed deletion leaves the account halted while another tab's deletion is under way", async ({ api, tabs }) => {
  const a = await signedIn(tabs);
  const b = await tabs.openApp('/', { hidden: true, token: 'token-b' });
  api.step();
  await a.fire('delete', 'deleteAccount');
  await expect.poll(() => api.received.filter((request) => request.path === '/account/delete')).toHaveLength(1);
  await b.fire('delete', 'deleteAccount');
  await expect.poll(() => api.received.filter((request) => request.path === '/account/delete')).toHaveLength(2);

  api.deleteFails = true;
  api.allow();
  expect(await a.settled('delete')).toMatchObject({ ok: false });

  await expect(a.write('createNote', 'alice', 'n1', verbs)).rejects.toThrow('This account is signed out in this browser.');
  api.deleteFails = false;
  api.flow();
  expect(await b.settled('delete')).toMatchObject({ ok: true });
});

test('a deletion left by a tab that closed mid-request no longer halts the account once it signs in again', async ({
  api,
  tabs,
}) => {
  const a = await signedIn(tabs);
  const b = await tabs.openApp('/', { hidden: true, token: 'token-b' });
  api.step();
  await b.fire('delete', 'deleteAccount');
  await expect.poll(() => api.received.at(-1)?.path).toBe('/account/delete');
  await b.close();
  api.deleteFails = true;
  api.flow();

  const c = await tabs.openApp('/', { hidden: true, token: 'token-b' });
  await wait(500);

  await c.write('createNote', 'alice', 'n1', verbs);
  await expect.poll(() => api.server.get('n1')?.title).toBe('Verbs');
  expect(await a.path()).toBe('/');
});

test('an account the server failed to delete stays signed in and keeps syncing', async ({ api, tabs }) => {
  const a = await signedIn(tabs);
  api.deleteFails = true;

  await a.fire('delete', 'deleteAccount');

  expect(await a.settled('delete')).toMatchObject({ ok: false });
  await a.write('createNote', 'alice', 'n1', verbs);
  await expect.poll(() => api.server.get('n1')?.title).toBe('Verbs');
  expect(await a.path()).toBe('/');
});

test('after one account signs out, the next to sign in on the browser sees none of its notes or drafts', async ({ tabs }) => {
  const a = await signedIn(tabs);
  await a.write('createNote', 'alice', 'n1', verbs);
  const b = await draftingTab(tabs);
  await a.fire('out', 'signOut');
  expect(await a.settled('out')).toMatchObject({ ok: true });
  await a.close();
  await b.close();

  const bob = await tabs.openApp('/notes/n1', { user: 'bob' });
  await bob.holds();

  await expect(bob.page.getByText('Verbs')).toHaveCount(0);
  await expect(bob.page.getByText('Hola')).toHaveCount(0);
  expect(await bob.read('allNotes', 'alice')).toEqual([]);
  await expect.poll(() => bob.drafts()).toEqual([]);
});

test('signing in again after signing out syncs the account back and takes its edits', async ({ api, tabs }) => {
  const a = await signedIn(tabs);
  await a.write('createNote', 'alice', 'n1', verbs);
  await expect.poll(() => api.server.get('n1')?.title).toBe('Verbs');
  await a.fire('out', 'signOut');
  expect(await a.settled('out')).toMatchObject({ ok: true });
  await a.close();

  const again = await signedIn(tabs);

  expect((await again.read('allNotes', 'alice')).map((note) => note.id)).toEqual(['n1']);
  await again.write('createNote', 'alice', 'n2', verbs);
  await expect.poll(() => !!api.server.get('n2')).toBe(true);
});

for (const offline of [true, false]) {
  test(`the sign-out warning ${offline ? 'offline' : 'online'} has its three buttons on one row in a 1280 px window`, async ({ api, tabs }) => {
    const a = await signedIn(tabs, '/settings');
    await a.page.setViewportSize({ width: 1280, height: 800 });
    api.offline = true;
    await a.write('createNote', 'alice', 'n1', verbs);
    await a.write('createNote', 'alice', 'n2', { ...verbs, title: 'Nouns' });
    await expect.poll(() => a.unsent()).toBe(2);
    if (offline) await a.page.context().setOffline(true);

    await a.page.getByRole('button', { name: 'Sign out' }).click();

    const dialog = a.page.getByRole('alertdialog');
    await expect(dialog.getByRole('button')).toHaveCount(3);
    // Measured at once, in the app's fonts, once the dialog has finished opening.
    const tops = await dialog.evaluate(async (element) => {
      await document.fonts.ready;
      await Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished));
      return [...element.querySelectorAll('button')].map((button) => Math.round(button.getBoundingClientRect().top));
    });
    expect(new Set(tops).size).toBe(1);
  });
}

test('a tab left open since signing out leaves alone what the account writes once it is back in another tab', async ({ tabs }) => {
  const a = await signedIn(tabs);
  await a.fire('out', 'signOut');
  expect(await a.settled('out')).toMatchObject({ ok: true });
  await expect.poll(() => a.path()).toBe('/login');

  // In view, so it takes the database over and syncs the account back before it opens.
  const b = await signedIn(tabs, '/notes/new');
  await expect(b.editor).toBeVisible();
  await b.test('freeze');
  await typeAtEnd(b, 'Hola');
  await wait(1000);

  expect(await b.drafts()).toHaveLength(1);
  expect(await a.drafts()).toHaveLength(1);
});

test('a version of a note in conflict stops Sign out, which leads back to it, and once it is kept and sent signs out', async ({ api, tabs }, testInfo) => {
  const a = await signedIn(tabs, '/notes/n1');
  await a.write('createNote', 'alice', 'n1', verbs);
  await expect(a.editor).toHaveText('ser');
  const b = await tabs.openApp('/notes/n1', { hidden: true, token: 'token-b' });
  await expect(b.editor).toHaveText('ser');
  // b's save waits in its worker until a's edit is stored.
  await b.test('freeze');
  await typeAtEnd(b, ' o estar');
  await typeAtEnd(a, ' y haber');
  await expect(a.status).toHaveText('Saved');
  await b.test('thaw');
  await expect(b.page.getByRole('alert')).toContainText('This note was changed somewhere else while you were editing it.');
  await expect.poll(() => b.unsent()).toBe(0);
  const settings = async () => {
    await b.page.getByRole('link', { name: 'Profile and settings' }).click();
    await b.page.getByRole('button', { name: 'Sign out', exact: true }).click();
  };

  await settings();

  const warning = b.page.getByRole('alertdialog', { name: '1 thing you wrote isn’t saved' });
  await expect(warning.getByRole('listitem')).toHaveText(['VerbsYour changes to the note']);
  await b.page.screenshot({ path: testInfo.outputPath('sign-out-unsaved.png') });
  await warning.getByRole('button', { name: 'Go to the note' }).click();
  await expect(b.editor).toHaveText('ser o estar');
  // Its arrival moves the buttons below it, and a press under way would miss.
  await expect(b.page.getByRole('button', { name: 'Note options' })).toBeVisible();
  await b.page.getByRole('button', { name: 'Keep my version' }).click();
  await expect.poll(() => api.server.get('n1')?.content).toBe('ser o estar');
  await expect.poll(() => b.unsent()).toBe(0);
  await settings();

  await expect.poll(() => b.path()).toBe('/login');
  expect(await b.drafts()).toEqual([]);
});

test('what another open tab holds unsaved is named as in that tab, where alone it can be saved', async ({ tabs }) => {
  const a = await signedIn(tabs, '/notes/n1');
  await a.write('createNote', 'alice', 'n1', verbs);
  await expect(a.editor).toHaveText('ser');
  const b = await tabs.openApp('/notes/n1', { hidden: true, token: 'token-b' });
  await expect(b.editor).toHaveText('ser');
  await b.page.getByRole('button', { name: 'Add flashcard' }).click();
  await b.page.getByRole('textbox', { name: 'Front' }).fill('Which verb?');
  await b.test('freeze');
  await typeAtEnd(b, ' o estar');
  await typeAtEnd(a, ' y haber');
  await expect(a.status).toHaveText('Saved');
  await b.test('thaw');
  await expect(b.page.getByRole('alert')).toContainText('This note was changed somewhere else while you were editing it.');
  await expect.poll(() => a.unsent()).toBe(0);

  await a.page.getByRole('link', { name: 'Profile and settings' }).click();
  await a.page.getByRole('button', { name: 'Sign out', exact: true }).click();

  const warning = a.page.getByRole('alertdialog', { name: '2 things you wrote aren’t saved' });
  await expect(warning).toContainText('Signing out deletes them. To keep them, save them in the tab they’re open in.');
  await expect(warning.getByRole('listitem')).toHaveText(['VerbsYour changes to the note, in another tab', 'VerbsA flashcard, in another tab']);
  await expect(warning.getByRole('link')).toHaveCount(0);
  await expect(warning.getByRole('button')).toHaveText(['Cancel', 'Sign out anyway']);

  await b.close();
  // Until the browser lets go of the closed tab's lock, it still counts as open.
  const openTabs = () => a.page.evaluate(async () => (await navigator.locks.query()).held!.filter((lock) => lock.name!.startsWith('memorylab-tab/')).length);
  await expect.poll(openTabs).toBe(1);
  await warning.getByRole('button', { name: 'Cancel' }).click();
  await a.page.getByRole('button', { name: 'Sign out', exact: true }).click();

  await warning.getByRole('link', { name: 'Verbs' }).first().click();
  await expect(a.page.getByRole('button', { name: 'Keep my version' })).toBeVisible();
  await expect(a.page.getByRole('textbox', { name: 'Front' })).toHaveValue('Which verb?');
});
