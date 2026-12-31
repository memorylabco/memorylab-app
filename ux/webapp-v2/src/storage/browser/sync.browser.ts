import { expect, note, test, type Tab } from './fixtures';

const present = async (tab: Tab, id: string) => (await tab.read('getDocument', 'alice', id))?.id === id;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test.beforeEach(({ api }) => api.accept('token-a', 'token-b'));

test.describe('which tab syncs', () => {
  test('only the holding tab syncs, one run at a time, and the next holder takes over when it closes', async ({ api, tabs }) => {
    const a = await tabs.open({ token: 'token-a' });
    await a.holds();
    const b = await tabs.open({ hidden: true, token: 'token-b' });

    await Promise.all([
      a.write('createNote', 'alice', 'from-a', note('From a')),
      b.write('createNote', 'alice', 'from-b', note('From b')),
      b.write('createNote', 'alice', 'from-b-2', note('From b again')),
    ]);
    await expect.poll(() => ['from-a', 'from-b', 'from-b-2'].map((id) => !!api.server.get(id))).toEqual([true, true, true]);
    expect(new Set(api.received.map((request) => request.token))).toEqual(new Set(['token-a']));

    await a.close();
    await b.holds();
    api.server.save({ id: 'from-phone', title: 'From the phone' });
    await b.write('createNote', 'alice', 'after-close', note('After a closed'));

    await expect.poll(() => !!api.server.get('after-close')).toBe(true);
    await expect.poll(() => present(b, 'from-phone')).toBe(true);
    expect(api.received.at(-1)?.token).toBe('token-b');
    expect(api.mostInFlight()).toBe(1);
  });

  test('after a hand-over the old holder stops syncing, timer and all, and the new one syncs on its timer', async ({ api, tabs }) => {
    const a = await tabs.open({ token: 'token-a', syncEveryMs: 300 });
    await a.holds();
    const b = await tabs.open({ hidden: true, token: 'token-b', syncEveryMs: 300 });
    await expect.poll(() => api.pulls().filter((pull) => pull.token === 'token-a').length).toBeGreaterThan(2);

    await a.setVisible(false);
    await b.setVisible(true);
    await b.holds();
    await wait(500);
    const since = api.received.length;
    await wait(1500);

    const after = api.received.slice(since);
    expect(after.filter((request) => request.token === 'token-a')).toEqual([]);
    expect(after.filter((request) => request.token === 'token-b').length).toBeGreaterThan(2);
  });
});

test('each request takes a fresh ID token from the page, refreshing one the server calls expired', async ({ api, tabs }) => {
  api.accept('token-1');
  const a = await tabs.open({ token: 'token-1' });
  await a.write('createNote', 'alice', 'n1', note('With the first token'));
  await expect.poll(() => !!api.server.get('n1')).toBe(true);

  // An hour on, the first token has expired, and Firebase hands out its successor only when made to refresh.
  api.accept('token-2');
  await a.setToken('token-1', 'token-2');
  await a.write('createNote', 'alice', 'n2', note('After the first expired'));
  await expect.poll(() => !!api.server.get('n2')).toBe(true);

  // Firebase refreshed the token itself.
  api.accept('token-3');
  await a.setToken('token-3');
  await a.write('createNote', 'alice', 'n3', note('With a token Firebase refreshed'));
  await expect.poll(() => !!api.server.get('n3')).toBe(true);
  expect(api.received.at(-1)?.token).toBe('token-3');
});

test.describe('when sync runs', () => {
  test('a write in a tab that does not hold the database is pushed by the holder', async ({ api, tabs }) => {
    const a = await tabs.open({ token: 'token-a' });
    await a.holds();
    const b = await tabs.open({ hidden: true, token: 'token-b' });

    await b.write('createNote', 'alice', 'from-b', note('From b'));

    await expect.poll(() => api.server.get('from-b')?.title).toBe('From b');
  });

  test('when the connection comes back, in any tab, a write made offline is pushed', async ({ api, tabs }) => {
    const a = await tabs.open({ token: 'token-a' });
    await a.holds();
    const b = await tabs.open({ hidden: true, token: 'token-b' });
    api.offline = true;
    await b.write('createNote', 'alice', 'offline', note('Written offline'));
    await wait(500);
    api.offline = false;

    await b.online();

    await expect.poll(() => api.server.get('offline')?.title).toBe('Written offline');
  });

  test('returning to the tab pulls what changed elsewhere', async ({ api, tabs }) => {
    const a = await tabs.open({ token: 'token-a' });
    await a.holds();
    await expect.poll(() => api.pulls().length).toBeGreaterThan(0);
    await expect(a.notes).toHaveText('0');
    api.server.save({ id: 'from-phone', title: 'From the phone' });
    await a.setVisible(false);
    await wait(500);

    await a.setVisible(true);

    await expect(a.notes).toHaveText('1');
  });

  test('a sign-out stops a sync under way from bringing the account back', async ({ api, tabs }) => {
    for (let n = 1; n <= 3; n++) api.server.save({ id: `n${n}`, title: `Note ${n}` });
    api.step();
    const a = await tabs.open({ token: 'token-a', syncEveryMs: 300 });
    await expect.poll(() => api.waiting()).toBe(1);

    await a.fire('removed', 'removeUserData', 'alice');
    api.flow();
    expect(await a.settled('removed')).toMatchObject({ ok: true });
    await wait(1500);

    expect(await a.read('allNotes', 'alice')).toEqual([]);
    await expect(a.finished).toHaveText('false');
  });
});

test('a connection made in v2 reaches the server with every field, and its removal on another device reaches v2 as removed', async ({
  api,
  tabs,
}) => {
  const a = await tabs.open({ token: 'token-a' });
  await a.holds();
  const connection = {
    fromNoteId: 'forgetting-curve',
    toNoteId: 'spaced-repetition',
    relation: 'causes',
    reason: 'Spaced repetition was devised to flatten the forgetting curve.',
    fromQuestion: 'What does spaced repetition set out to counter?',
    toQuestion: 'The forgetting curve: what technique does it lead to?',
    madeBy: 'ai',
    model: 'gpt-5-mini',
    confidence: 0.82,
    state: 'applied',
  } as const;

  const { id } = await a.write('saveConnection', 'alice', connection);

  await expect.poll(() => api.server.get(id)).toMatchObject({ ...connection, contentType: 'connection', _deleted: false });

  api.server.save({ id, state: 'removed', updatedAt: Date.now() + 60_000 });
  await a.setVisible(false);
  await a.setVisible(true);

  await expect
    .poll(() => a.read('noteConnections', 'alice', 'spaced-repetition'))
    .toEqual([expect.objectContaining({ ...connection, state: 'removed', _deleted: false })]);
});

test.describe('first sync', () => {
  test.beforeEach(({ api }) => {
    for (let n = 1; n <= 1200; n++) api.server.save({ id: `n${n}`, title: `Note ${n}` });
    api.step();
    // Lets through the first sync's question of whether the account is new.
    api.allow();
  });

  test('asks for the most the server sends, counts the items as they arrive, and says when it has finished', async ({ api, tabs }) => {
    const a = await tabs.open({ token: 'token-a' });
    await expect(a.received).toHaveText('0');
    await expect(a.finished).toHaveText('false');

    for (const count of ['500', '1000', '1200']) {
      api.allow();
      await expect(a.received).toHaveText(count);
      await expect(a.finished).toHaveText('false');
    }
    api.allow();

    await expect(a.finished).toHaveText('true');
    expect(api.pulls().map((pull) => pull.body.batchSize)).toEqual([1, 500, 500, 500, 500]);
  });

  test('interrupted by a reload, resumes from its checkpoint and finishes once everything has arrived', async ({ api, tabs }) => {
    const a = await tabs.open({ token: 'token-a' });
    api.allow();
    await expect(a.received).toHaveText('500');

    await a.reload();
    await expect(a.received).toHaveText('500');
    await expect(a.finished).toHaveText('false');
    api.flow();

    await expect(a.finished).toHaveText('true');
    await expect(a.received).toHaveText('1200');
    expect(api.pulls().map((pull) => pull.body.checkpoint).slice(-3)).toEqual([
      { token: 'save-500' },
      { token: 'save-1000' },
      { token: 'save-1200' },
    ]);
  });

  test('interrupted by a hand-over, the next holder resumes it and every tab sees it finish', async ({ api, tabs }) => {
    const a = await tabs.open({ token: 'token-a' });
    await a.holds();
    const b = await tabs.open({ hidden: true, token: 'token-b' });
    api.allow();
    await expect(b.received).toHaveText('500');

    await a.close();
    await b.holds();
    await expect(b.finished).toHaveText('false');
    api.flow();

    await expect(b.finished).toHaveText('true');
    await expect(b.received).toHaveText('1200');
    expect(api.pulls().at(-3)?.body.checkpoint).toEqual({ token: 'save-500' });
  });
});

test('every tab shows the same count of edits not yet sent, after each write and each push', async ({ api, tabs }) => {
  const a = await tabs.open({ token: 'token-a' });
  await a.holds();
  const b = await tabs.open({ hidden: true, token: 'token-b' });
  await expect(a.finished).toHaveText('true');
  api.offline = true;

  await a.write('createNote', 'alice', 'n1', note('One'));
  await b.write('createNote', 'alice', 'n2', note('Two'));
  await expect(a.unsent).toHaveText('2');
  await expect(b.unsent).toHaveText('2');

  api.offline = false;
  await b.online();

  await expect(a.unsent).toHaveText('0');
  await expect(b.unsent).toHaveText('0');
});

test("a write to the Study AI's checkpoints starts no sync, as sync never sends them", async ({ api, tabs }) => {
  const a = await tabs.open({ token: 'token-a' });
  await a.holds();
  await expect(a.finished).toHaveText('true');
  // Opening the tab asks for a sync more than once, and the next can start as the first ends.
  await expect(async () => {
    const sent = api.received.length;
    await wait(1000);
    expect(api.received.length).toBe(sent);
  }).toPass({ timeout: 20_000 });
  const before = api.received.length;

  await a.write('saveAgentCheckpoint', 'alice', { threadId: 't1', namespace: 'quiz:1', checkpointId: 'cp-1', checkpoint: '{}', metadata: '{}' });
  await wait(1000);

  expect(api.received.length).toBe(before);
  await a.write('createNote', 'alice', 'n1', note('A note'));
  await expect.poll(() => !!api.server.get('n1')).toBe(true);
});

test('every tab says it cannot sync once the server has failed for a while, edits unsent or not, and Synced once it answers', async ({ api, tabs }) => {
  const options = { token: 'token-a', syncEveryMs: 300, failingAfterMs: 1000 };
  const a = await tabs.openApp('/notes', options);
  await a.holds();
  const b = await tabs.openApp('/notes', { ...options, hidden: true });
  const state = (tab: typeof a) => tab.page.getByRole('banner');
  await expect(state(a)).toContainText('Synced');
  await expect(state(b)).toContainText('Synced');

  api.fails = true;
  for (const tab of [a, b]) await expect(state(tab)).toContainText('Can’t sync · saved on this device');
  await b.write('createNote', 'alice', 'n1', note('Written while syncing fails'));
  await wait(1000);
  for (const tab of [a, b]) await expect(state(tab)).toContainText('Can’t sync · saved on this device');

  api.fails = false;
  for (const tab of [a, b]) await expect(state(tab)).toContainText('Synced');
  expect(api.server.get('n1')?.title).toBe('Written while syncing fails');
});

test('losing the connection for a moment starts the wait before a tab says it cannot sync again', async ({ api, tabs }) => {
  const a = await tabs.openApp('/notes', { token: 'token-a', syncEveryMs: 300, failingAfterMs: 4000 });
  await a.holds();
  const state = a.page.getByRole('banner');
  await expect(state).toContainText('Synced');
  api.fails = true;
  await expect(state).toContainText('Can’t sync · saved on this device', { timeout: 15_000 });

  await a.page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await a.online();

  await expect(state).toContainText('Synced', { timeout: 3000 });
  await expect(state).toContainText('Can’t sync · saved on this device', { timeout: 15_000 });
});

test('a tab out of view still lets the database file go after the browser goes offline', async ({ api, tabs }) => {
  const a = await tabs.open({ token: 'token-a' });
  await a.holds();
  await expect(a.finished).toHaveText('true');
  await a.setVisible(false);
  const open = async () => (await a.test('status')).open;
  await expect.poll(open).toBe(false);
  const before = api.received.length;

  await a.page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await wait(500);

  await expect.poll(open).toBe(false);
  expect(api.received.length).toBe(before);
});
