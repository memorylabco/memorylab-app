import { expect, note, test, type AppTab } from './fixtures';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Notes in the page whatever the top bar says from now on, in order. */
const watchBar = (tab: AppTab) =>
  tab.page.evaluate(() => {
    const said: string[] = [];
    const states = ['Synced', 'Syncing…', 'Can’t sync', 'Offline'];
    const look = () => {
      const text = document.querySelector('header')?.textContent ?? '';
      const state = states.find((name) => text.includes(name));
      if (state && state !== said.at(-1)) said.push(state);
    };
    new MutationObserver(look).observe(document.body, { childList: true, subtree: true, characterData: true });
    look();
    Object.assign(window, { said });
  });
const said = (tab: AppTab) => tab.page.evaluate(() => (window as unknown as { said: string[] }).said);

// Nothing but the test's own steps starts a sync within a test.
const options = { token: 'token-a', syncEveryMs: 10 * 60_000 };

test.beforeEach(({ api }) => api.accept('token-a', 'token-b'));

test('an edit made offline is sent when the browser is back, though a request from before was never answered', async ({ api, tabs }) => {
  const a = await tabs.openApp('/notes', options);
  await a.holds();
  const bar = a.page.getByRole('banner');
  await expect(bar).toContainText('Synced', { timeout: 15_000 });
  api.neverAnswer('/sync/push');
  await a.write('createNote', 'alice', 'n1', note('On its way as the network went'));
  await expect.poll(() => api.received.at(-1)?.path).toBe('/sync/push');

  await a.page.context().setOffline(true);
  await expect(bar).toContainText('Offline');
  await a.write('createNote', 'alice', 'n2', note('Written offline'));
  await watchBar(a);
  api.answerAgain();
  await a.page.context().setOffline(false);

  await expect.poll(() => api.server.get('n2')?.title).toBe('Written offline');
  expect(api.server.get('n1')?.title).toBe('On its way as the network went');
  await expect(bar).toContainText('Synced');
  expect((await said(a)).filter((state) => state === 'Synced')).toHaveLength(1);
});

test('an edit is sent once the server answers again after going silent, and the top bar says it could not sync until then', async ({ api, tabs }) => {
  const a = await tabs.openApp('/notes', { ...options, syncEveryMs: 500, requestWaitMs: 1000, failingAfterMs: 1000 });
  await a.holds();
  const bar = a.page.getByRole('banner');
  await expect(bar).toContainText('Synced', { timeout: 15_000 });
  api.neverAnswer('/sync/push');
  api.neverAnswer('/sync/pull');
  await a.write('createNote', 'alice', 'n1', note('Written into the silence'));
  await expect(bar).toContainText('Syncing…');
  await watchBar(a);
  await expect(bar).toContainText('Can’t sync');
  expect(await said(a)).not.toContain('Synced');

  api.answerAgain();

  await expect.poll(() => api.server.get('n1')?.title).toBe('Written into the silence');
  await expect(bar).toContainText('Synced');
});

test('an edit is sent by the tab that takes over while the other waits for an answer', async ({ api, tabs }) => {
  const a = await tabs.open(options);
  await a.holds();
  const b = await tabs.open({ ...options, hidden: true, token: 'token-b' });
  await expect(b.finished).toHaveText('true');
  api.neverAnswer('/sync/push');
  await a.write('createNote', 'alice', 'n1', note('Written in the first tab'));
  await expect.poll(() => api.received.at(-1)?.path).toBe('/sync/push');
  api.answerAgain();

  await a.setVisible(false);
  await b.setVisible(true);

  await expect.poll(() => api.server.get('n1')?.title).toBe('Written in the first tab');
  await expect(a.unsent).toHaveText('0');
});

test('an edit is sent when a tab long out of view comes back, though its last request was never answered', async ({ api, tabs }) => {
  const a = await tabs.open({ ...options, requestWaitMs: 1000 });
  await a.holds();
  await expect(a.finished).toHaveText('true');
  api.neverAnswer('/sync/push');
  await a.write('createNote', 'alice', 'n1', note('Written before leaving the tab'));
  await expect.poll(() => api.received.at(-1)?.path).toBe('/sync/push');
  await a.setVisible(false);
  await wait(2500);
  api.answerAgain();

  await a.setVisible(true);

  await expect.poll(() => api.server.get('n1')?.title).toBe('Written before leaving the tab');
});

test('an edit made while the sign-in has expired is sent once it is good again', async ({ api, tabs }) => {
  const a = await tabs.open({ ...options, syncEveryMs: 500 });
  await a.holds();
  await expect(a.finished).toHaveText('true');
  api.accept('token-new');
  await a.write('createNote', 'alice', 'n1', note('Written while signed in by an old token'));
  await wait(1500);
  expect(api.server.get('n1')).toBeUndefined();

  await a.setToken('token-new');

  await expect.poll(() => api.server.get('n1')?.title).toBe('Written while signed in by an old token');
  await expect(a.unsent).toHaveText('0');
});
