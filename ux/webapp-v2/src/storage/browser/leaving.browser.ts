import type { BrowserContext } from '@playwright/test';

import { expect, holdDatabase, note, test, type Status, type Tab } from './fixtures';

// A browser tells a page it is about to be left before asking for the next one, and the page stays when that is a download.
const leave = ({ page }: Tab) => page.evaluate(() => void window.dispatchEvent(new Event('beforeunload', { cancelable: true })));

const readInBackground = (tab: Tab, id: string) =>
  tab.page.evaluate((id) => {
    const reading = { done: false };
    Object.assign(window, { reading });
    void window.harness.storage.read('getDocument', 'alice', id).then(() => (reading.done = true));
  }, id);
const readDone = (tab: Tab) => tab.page.evaluate(() => (window as unknown as { reading: { done: boolean } }).reading.done);

test('a tab whose page is being left saves what it is sent but reads nothing, until it turns out to stay', async ({ tabs }) => {
  const tab = await tabs.open();
  await tab.write('createNote', 'alice', 'n1', note('One'));
  await leave(tab);

  await readInBackground(tab, 'n1');
  const saved = await tab.write('createNote', 'alice', 'n2', note('Written while leaving'));

  expect(await readDone(tab)).toBe(false);
  await expect.poll(() => readDone(tab), { timeout: 10_000 }).toBe(true);
  expect(await tab.read('getDocument', 'alice', 'n2')).toEqual(saved);
});

test('a tab left as it reads what it opened with stops part-way', async ({ page, tabs }) => {
  await page.goto(`/src/storage/harness/harness.html?db=${tabs.name}-other`);
  const release = await holdDatabase(page, tabs.name);
  const tab = await tabs.open();
  await expect(tab.lasting).toHaveText('true');
  const asked = 500;
  await tab.page.evaluate((asked) => {
    const read = { count: 0 };
    Object.assign(window, { read });
    for (let n = 0; n < asked; n++) {
      void window.harness.storage.read('allNotes', 'alice').then(() => {
        if (++read.count === 1) window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
      });
    }
  }, asked);
  const count = () => tab.page.evaluate(() => (window as unknown as { read: { count: number } }).read.count);

  await release();
  await expect.poll(count).toBeGreaterThan(0);
  await tab.write('createNote', 'alice', 'n1', note('Waits for the reads before it'));

  expect(await count()).toBeLessThan(asked);
  await expect.poll(count, { timeout: 15_000 }).toBe(asked);
});

test('a note written as its tab is being left is saved without waiting, though the database is still to open', async ({ page, tabs }) => {
  await page.goto(`/src/storage/harness/harness.html?db=${tabs.name}-other`);
  const release = await holdDatabase(page, tabs.name);
  const tab = await tabs.open();
  await expect(tab.lasting).toHaveText('true');
  await tab.fire('written', 'createNote', 'alice', 'n1', note('Written before the database opened'));
  await leave(tab);

  await release();

  expect((await tab.settled('written', 2000)).ok).toBe(true);
});

/** Opens a tab and leaves it as its database waits for SQLite's code, which the returned function then lets through. */
async function leaveAsItOpens(context: BrowserContext, open: () => Promise<Tab>) {
  let fetched!: () => void;
  const held = new Promise<void>((resolve) => (fetched = resolve));
  let asked = false;
  await context.route('**/*.wasm', async (route) => {
    asked = true;
    await held;
    await route.continue();
  });
  const tab = await open();
  await expect.poll(() => asked).toBe(true);
  await leave(tab);
  return { tab, fetched };
}

test('a note written as its tab is being left is saved without waiting, though the database is opening', async ({ context, tabs }) => {
  const { tab, fetched } = await leaveAsItOpens(context, () => tabs.open());
  await readInBackground(tab, 'n1');
  fetched();
  await tab.page.waitForTimeout(500);
  await tab.fire('written', 'createNote', 'alice', 'n1', note('Written while the database opened'));

  expect((await tab.settled('written', 1500)).ok).toBe(true);
  expect(await readDone(tab)).toBe(false);
});

test('a tab left as it signs in opens the database only once it turns out to stay, as the next page signs in again', async ({ api, context, tabs }) => {
  api.accept('token-a');
  const { tab, fetched } = await leaveAsItOpens(context, () => tabs.open({ token: 'token-a' }));
  fetched();
  await tab.page.waitForTimeout(1000);

  expect((await tab.test('status')).open).toBe(false);
  await expect.poll(async () => (await tab.test('status')).open, { timeout: 15_000 }).toBe(true);
});

test('a write that opens the database as its tab is being left starts no sync until the tab turns out to stay', async ({ api, context, tabs }) => {
  api.accept('token-a');
  const { tab, fetched } = await leaveAsItOpens(context, () => tabs.open({ token: 'token-a', syncEveryMs: 10 * 60_000 }));
  await tab.fire('written', 'createNote', 'alice', 'n1', note('Written before the database opened'));
  fetched();

  expect((await tab.settled('written', 2000)).ok).toBe(true);
  await tab.page.waitForTimeout(500);
  expect(api.received).toEqual([]);
  await expect.poll(() => api.server.get('n1')?.title, { timeout: 15_000 }).toBe('Written before the database opened');
});

test('a sync that fails as its tab is being left writes nothing', async ({ api, tabs }) => {
  api.accept('token-a');
  const tab = await tabs.open({ token: 'token-a', syncEveryMs: 10 * 60_000 });
  await expect(tab.finished).toHaveText('true', { timeout: 15_000 });
  await expect.poll(() => api.inFlight()).toBe(0);
  api.step();
  await tab.page.evaluate(() => window.harness.storage.sync());
  await expect.poll(() => api.waiting()).toBe(1);
  await tab.test(`crash:${Number.MAX_SAFE_INTEGER}`);
  await leave(tab);

  api.fails = true;
  const answered = tab.page.waitForEvent('requestfinished', (request) => request.url().endsWith('/sync/pull'));
  api.allow(Infinity);
  await answered;
  await tab.page.waitForTimeout(500);

  expect((await tab.test('status')).fileChanges).toBe(0);
});

test('a sync answered as its tab is being left is stored once the tab turns out to stay', async ({ api, tabs }) => {
  api.accept('token-a');
  const tab = await tabs.open({ token: 'token-a', syncEveryMs: 10 * 60_000 });
  await expect(tab.finished).toHaveText('true', { timeout: 15_000 });
  await expect.poll(() => api.inFlight()).toBe(0);
  api.server.save({ id: 'from-phone', title: 'From the phone' });
  api.step();
  await tab.page.evaluate(() => window.harness.storage.sync());
  await expect.poll(() => api.waiting()).toBe(1);
  const changes = await tab.changes();
  await leave(tab);

  const answered = tab.page.waitForEvent('requestfinished', (request) => request.url().endsWith('/sync/pull'));
  api.allow(Infinity);
  await answered;
  await tab.write('createNote', 'bob', 'n1', note('Shows the worker has taken the answer'));

  // The write's own change is the only one.
  expect(await tab.changes()).toBe(changes + 1);
  await expect.poll(() => tab.read('getDocument', 'alice', 'from-phone'), { timeout: 10_000 }).toMatchObject({ title: 'From the phone' });
});

type Text = { title: string; content: string };

test('keeps every saved note whole when the browser is killed at any point of a later save', async ({ tabs }) => {
  test.setTimeout(180_000);
  const long = (text: string): Text => ({ title: text, content: `${text}. `.repeat(1500) });
  const saving = async (round: number, crash: number) => {
    const tab = await tabs.open();
    await tab.write('createNote', 'alice', `n${round}`, long('Before'));
    await tab.test(`crash:${crash}`);
    return tab;
  };
  const whole = await saving(0, Infinity);
  await whole.write('updateDocument', 'alice', 'n0', long('After'));
  const { fileChanges } = (await whole.test('status')) as Status;
  await whole.close();
  expect(fileChanges).toBeGreaterThan(0);

  const points = Math.min(fileChanges, 12);
  for (let point = 1; point <= points; point++) {
    const crash = 1 + Math.round(((point - 1) * (fileChanges - 1)) / (points - 1));
    const tab = await saving(point, crash);
    await tab.fire('save', 'updateDocument', 'alice', `n${point}`, long('After'));
    // The browser lets a worker's locks go once it has ended.
    await expect
      .poll(() => tab.page.evaluate(async (lock) => (await navigator.locks.query()).held?.some(({ name }) => name === lock), `${tabs.name}-database`))
      .toBe(false);
    await tab.close();

    const next = await tabs.open();
    const at = `at change ${crash} of ${fileChanges}`;
    for (let n = 0; n <= point; n++) {
      const { title, content } = (await next.read('getDocument', 'alice', `n${n}`)) as unknown as Text;
      expect([long('Before'), long('After')], at).toContainEqual({ title, content });
    }
    await next.close();
  }
});

