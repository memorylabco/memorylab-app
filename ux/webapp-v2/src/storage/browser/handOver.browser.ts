import { expect, note, test, type Tab } from './fixtures';

const present = async (tab: Tab, id: string) => (await tab.read('getDocument', 'alice', id))?.id === id;

test('one tab holds the database, and another reads and writes through it', async ({ tabs }) => {
  const a = await tabs.open();
  await a.holds();
  const b = await tabs.open({ hidden: true });

  await b.write('createNote', 'alice', 'from-b', note('From b'));

  expect(await b.holder()).toBe(false);
  expect(await present(a, 'from-b')).toBe(true);
  expect(await present(b, 'from-b')).toBe(true);
});

test('closing the holding tab hands the database to another tab, losing no write', async ({ tabs }) => {
  const a = await tabs.open();
  await a.holds();
  const b = await tabs.open({ hidden: true });
  await a.write('createNote', 'alice', 'from-a', note('From a'));
  await b.write('createNote', 'alice', 'from-b', note('From b'));

  await a.close();

  await b.holds();
  expect(await present(b, 'from-a')).toBe(true);
  expect(await present(b, 'from-b')).toBe(true);
});

/** Waits until so many tabs are in line for the database, so the first of them is known to be next. */
const inLine = (tab: Tab, database: string, count: number) =>
  expect
    .poll(() =>
      tab.page.evaluate(async (lock) => {
        const { pending = [] } = await navigator.locks.query();
        return pending.filter(({ name }) => name === lock).length;
      }, `${database}-database`),
    )
    .toBe(count);

for (const next of ['another tab', 'the tab that sent it'] as const) {
  test(`a write sent as the holding tab closes is saved by the next holder, ${next}, and read from both`, async ({ tabs }) => {
    const a = await tabs.open();
    await a.holds();
    const first = await tabs.open({ hidden: true });
    await inLine(a, tabs.name, 1);
    const second = await tabs.open({ hidden: true });
    await inLine(a, tabs.name, 2);
    const [writer, other] = next === 'another tab' ? [second, first] : [first, second];

    await writer.fire('as-it-closed', 'createNote', 'alice', 'as-it-closed', note('As it closed'));
    await a.close();

    expect(await writer.settled('as-it-closed')).toMatchObject({ ok: true });
    await first.holds();
    expect(await present(writer, 'as-it-closed')).toBe(true);
    expect(await present(other, 'as-it-closed')).toBe(true);
  });
}

test('a write the holder took but had not answered when it closed is saved by the next holder', async ({ tabs }) => {
  const a = await tabs.open();
  await a.holds();
  const b = await tabs.open({ hidden: true });
  const writer = await tabs.open({ hidden: true });
  await a.test('stall');

  await writer.fire('stalled', 'createNote', 'alice', 'stalled', note('Stalled'));
  await expect.poll(async () => (await a.test('status')).requestsIgnored).toBeGreaterThan(0);
  await a.close();

  expect(await writer.settled('stalled')).toMatchObject({ ok: true });
  expect(await present(b, 'stalled')).toBe(true);
});

test('a write the holder committed but never answered gives its first result once, when resent', async ({ tabs }) => {
  const a = await tabs.open();
  await a.holds();
  const b = await tabs.open({ hidden: true });
  const writer = await tabs.open({ hidden: true });
  await a.test('mute');

  await writer.fire('muted', 'createNote', 'alice', 'muted', note('Muted'));
  await expect.poll(() => present(a, 'muted')).toBe(true);
  await a.close();

  const settled = await writer.settled('muted');
  expect(settled).toMatchObject({ ok: true, result: { id: 'muted', title: 'Muted' } });
  await b.holds();
  expect((await b.read('allNotes', 'alice')).map((doc) => doc.id)).toEqual(['muted']);
});

test('a write the holder committed but never answered stays undone once the account is signed out', async ({ tabs }) => {
  const a = await tabs.open();
  await a.holds();
  const b = await tabs.open({ hidden: true });
  const writer = await tabs.open({ hidden: true });
  await a.test('mute');
  await writer.fire('before-sign-out', 'createNote', 'alice', 'before-sign-out', note('Before signing out'));
  await expect.poll(() => present(a, 'before-sign-out')).toBe(true);

  await a.write('removeUserData', 'alice');
  await a.close();

  expect(await writer.settled('before-sign-out')).toMatchObject({ ok: true });
  await b.holds();
  expect(await b.read('allNotes', 'alice')).toEqual([]);
});

test('a write first sent over an hour ago that no holder recorded is refused, not applied', async ({ tabs }) => {
  const a = await tabs.open();
  await a.holds();
  const b = await tabs.open({ hidden: true });
  const writer = await tabs.open({ hidden: true });
  await a.test('stall');
  await writer.fire('stale', 'createNote', 'alice', 'stale', note('Sent long ago'));
  await expect.poll(async () => (await a.test('status')).requestsIgnored).toBeGreaterThan(0);

  // As a tab suspended for over an hour finds it.
  await writer.test('age');
  await a.close();

  expect(await writer.settled('stale')).toMatchObject({ ok: false, error: expect.stringMatching(/too old/) });
  await b.holds();
  expect(await present(b, 'stale')).toBe(false);
});

test('the tab that comes into view takes the database over', async ({ tabs }) => {
  const a = await tabs.open();
  await a.holds();
  const b = await tabs.open({ hidden: true });

  await a.setVisible(false);
  await b.setVisible(true);

  await b.holds();
  // A tab hears that its lock was taken some time after the tab that took it holds it.
  await expect.poll(() => a.holder()).toBe(false);
  await a.write('createNote', 'alice', 'from-hidden-a', note('From hidden a'));
  expect(await present(b, 'from-hidden-a')).toBe(true);
});

test('a tab in view takes the database from a holder that goes out of view', async ({ tabs }) => {
  const a = await tabs.open();
  await a.holds();
  const b = await tabs.open({ hidden: true });
  await b.setVisible(true);
  await b.holds();
  // Two windows side by side: both in view, and a holds.
  await a.setVisible(false);
  await a.setVisible(true);
  await a.holds();
  await expect.poll(() => b.holder()).toBe(false);

  await a.setVisible(false);

  await b.holds();
});

test('a tab that comes back into view takes the database, though it hears late that another tab took it', async ({ tabs }) => {
  const a = await tabs.open();
  await a.holds();
  const b = await tabs.open({ hidden: true });
  // As a worker still opening the file on a slow machine answers its page before it hears that its lock was taken.
  await a.test('deafen');
  await b.setVisible(true);
  await b.holds();
  await b.fire('from-b', 'createNote', 'alice', 'from-b', note('From b'));
  await a.fire('from-a', 'createNote', 'alice', 'from-a', note('From a'));

  // Two windows side by side, both in view.
  await a.setVisible(false);
  await a.setVisible(true);
  await a.test('hear');

  await expect.poll(() => b.holder()).toBe(false);
  expect(await a.holder()).toBe(true);
  expect(await a.settled('from-a')).toMatchObject({ ok: true });
  expect(await b.settled('from-b')).toMatchObject({ ok: true });
  expect((await b.read('allNotes', 'alice')).map((doc) => doc.id).sort()).toEqual(['from-a', 'from-b']);
});

test('a tab in view takes the database from a tab out of view that holds it next', async ({ tabs }) => {
  const a = await tabs.open();
  await a.holds();
  const next = await tabs.open({ hidden: true });
  const inView = await tabs.open({ hidden: true });
  await inView.setVisible(true);
  await inView.holds();
  // Two windows side by side, both in view: a holds, and the hidden tab is first in line after it.
  await a.setVisible(false);
  await a.setVisible(true);
  await a.holds();
  await expect.poll(() => inView.holder()).toBe(false);

  await a.close();

  await inView.holds();
  await expect.poll(() => next.holder()).toBe(false);
});

test('when the holding tab is frozen in the background, the tab in use takes the database over', async ({
  browserName,
  tabs,
}) => {
  const a = await tabs.open();
  await a.holds();
  await a.write('createNote', 'alice', 'before-freeze', note('Before the freeze'));
  const b = await tabs.open({ hidden: true });
  await a.setVisible(false);
  // A browser freezes a tab only once it has been out of view for minutes.
  await expect.poll(async () => (await a.test('status')).open).toBe(false);

  const thaw = await freeze(a, browserName);
  const unanswered = b.read('getDocument', 'alice', 'before-freeze');
  const answeredBeforeTakeOver = await Promise.race([unanswered.then(() => true), wait(1000).then(() => false)]);
  await b.setVisible(true);

  expect(answeredBeforeTakeOver).toBe(false);
  await b.holds(5000);
  expect(await unanswered).toMatchObject({ id: 'before-freeze' });
  const started = Date.now();
  await b.write('createNote', 'alice', 'while-frozen', note('While a is frozen'));
  expect(await present(b, 'while-frozen')).toBe(true);
  expect(Date.now() - started).toBeLessThan(2000);

  await thaw();
  expect(await a.holder()).toBe(false);
  expect(await present(a, 'while-frozen')).toBe(true);
  await a.write('createNote', 'alice', 'after-thaw', note('After the thaw'));
  expect((await b.read('allNotes', 'alice')).map((doc) => doc.id).sort()).toEqual(['after-thaw', 'before-freeze', 'while-frozen']);
});

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Freezes the tab as a browser does one in the background, as far as a test can. Chromium's DevTools freeze the page
 * but leave its worker running, and the other browsers can't be made to freeze either, so the worker also holds every
 * task it would run until thawed.
 */
async function freeze(tab: Tab, browserName: string): Promise<() => Promise<unknown>> {
  await tab.test('freeze');
  if (browserName !== 'chromium') return () => tab.test('thaw');
  const cdp = await tab.page.context().newCDPSession(tab.page);
  await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
  return async () => {
    await cdp.send('Page.setWebLifecycleState', { state: 'active' });
    return tab.test('thaw');
  };
}
