import type { BrowserContext } from '@playwright/test';

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, profileDir, test, type AppTab, type Status, type Tabs } from './fixtures';

// Each stands in one kind of text a person can leave, and no two share a word.
const kept = {
  note: 'Quokkas sleep by day',
  card: 'Marsupial flashcard',
  deleted: 'Deleted long before',
  page: 'Lecture on wallabies',
  thread: 'Asked of Study AI',
  draft: 'Typed and never saved',
};
const texts = Object.values(kept);

const note = (title: string, content: string) => ({ title, content, tags: [], topicId: null });

type Browser = { context: BrowserContext; baseURL: string | undefined; tabs: Tabs };

/** Everything a page of this origin can read back from the browser, whichever tab stored it. */
async function stored({ context, baseURL, tabs }: Browser): Promise<string> {
  const page = await context.newPage();
  await page.route('**/blank', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await page.goto(`${baseURL}/blank`);
  const text = await page.evaluate(async (own) => {
    const out: string[] = [];
    const files = async (directory: FileSystemDirectoryHandle) => {
      for await (const [name, handle] of (directory as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
        if (handle.kind === 'directory') await files(handle as FileSystemDirectoryHandle);
        else out.push(name, new TextDecoder('latin1').decode(await (await (handle as FileSystemFileHandle).getFile()).arrayBuffer()));
      }
    };
    const root = await navigator.storage.getDirectory();
    // Playwright's WebKit keeps other tests' databases here too.
    await files(await root.getDirectoryHandle(own));
    out.push(JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage }));
    const settled = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    for (const { name } of await indexedDB.databases()) {
      const db = await settled(indexedDB.open(name!));
      for (const store of db.objectStoreNames) out.push(JSON.stringify(await settled(db.transaction(store).objectStore(store).getAll())));
      db.close();
    }
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) out.push(request.url, await (await cache.match(request))!.text());
    }
    return out.join('\n');
  }, `.${tabs.name}`);
  await page.close();
  return text;
}

/** The person's texts still in the browser, in any case, as search keeps a lowered copy. */
const left = async (browser: Browser, of = texts) => {
  const all = (await stored(browser)).toLowerCase();
  return of.filter((text) => all.includes(text.toLowerCase()));
};

async function signedIn(tabs: Tabs, path = '/') {
  const a = await tabs.openApp(path, { token: 'token-a' });
  await a.holds();
  await expect.poll(async () => (await a.read('syncStatus', 'alice')).finished, { timeout: 15_000 }).toBe(true);
  return a;
}

/** Gives alice one of each kind of text, all on the server but the draft and the thread. */
async function write(a: AppTab) {
  await a.write('createNote', 'alice', 'gone', note(kept.deleted, 'x'.repeat(20_000)));
  await a.write('deleteDocument', 'alice', 'gone');
  await a.write('createNote', 'alice', 'n1', {
    ...note(kept.note, `${kept.note}. `.repeat(1500)),
    flashcard: { front: kept.card, back: 'Yes', hint: '' },
  });
  await a.write('createDocument', { id: 'p1', userId: 'alice', contentType: 'page', title: kept.page, content: kept.page });
  await a.write('saveAgentCheckpoint', 'alice', {
    threadId: 't1',
    namespace: '',
    checkpointId: 'cp-1',
    checkpoint: JSON.stringify({ messages: [kept.thread] }),
    metadata: '{}',
  });
  await expect.poll(async () => (await a.read('syncStatus', 'alice')).unsent).toBe(0);
}

test.beforeEach(({ api }) => api.accept('token-a', 'token-b'));

for (const action of ['signOut', 'deleteAccount'] as const) {
  test(`${action} leaves none of the person's text in the browser, with another tab open`, async ({ baseURL, context, tabs }) => {
    const a = await signedIn(tabs);
    await write(a);
    const b = await tabs.openApp('/notes/new', { hidden: true, token: 'token-b' });
    await expect(b.editor).toBeVisible();
    await b.test('freeze');
    await b.editor.click();
    await b.page.keyboard.type(kept.draft);
    await expect.poll(() => b.drafts()).toHaveLength(1);
    expect(await left({ context, baseURL, tabs })).toEqual(expect.arrayContaining([kept.note, kept.card, kept.page, kept.thread, kept.draft]));

    await a.fire('out', action);
    expect(await a.settled('out')).toMatchObject({ ok: true });
    await b.test('thaw');
    await expect.poll(() => b.path()).toBe('/login');

    await expect.poll(() => b.drafts()).toEqual([]);
    expect(await left({ context, baseURL, tabs })).toEqual([]);
  });
}

test("Firefox's cache keeps no answer from the content API, which the next person could read there", async ({ api, browserName, tabs }, testInfo) => {
  test.skip(browserName !== 'firefox', "Only Firefox keeps a POST's answer in its cache");
  const cached = (text: string) => {
    const directory = join(profileDir(testInfo), 'cache2', 'entries');
    return readdirSync(directory).filter((entry) => readFileSync(join(directory, entry), 'latin1').includes(text)).length;
  };
  api.server.save({ id: 'n1', title: kept.note, content: kept.note });
  const a = await signedIn(tabs);
  await expect.poll(async () => (await a.read('getDocument', 'alice', 'n1'))?.title).toBe(kept.note);

  // Firefox writes its cache to disk some time after an answer, so one sent later shows that it has.
  await a.page.evaluate((url) => fetch(url, { method: 'POST' }).then((answer) => answer.text()), `${api.url}/sent-later`);
  await expect.poll(() => cached('sent-later'), { timeout: 30_000 }).toBeGreaterThan(0);

  expect(cached(kept.note)).toBe(0);
});

test('signing out leaves another account on the browser its notes and its unsent edits', async ({ baseURL, context, tabs }) => {
  const a = await signedIn(tabs);
  await write(a);
  await a.write('createNote', 'bob', 'b1', note('Written by Bob', 'Never sent'));

  await a.fire('out', 'signOut');
  expect(await a.settled('out')).toMatchObject({ ok: true });

  expect(await left({ context, baseURL, tabs })).toEqual([]);
  const bob = await tabs.openApp('/', { user: 'bob' });
  await bob.holds();
  expect(await bob.read('getDocument', 'bob', 'b1')).toMatchObject({ title: 'Written by Bob', content: 'Never sent' });
  expect((await bob.read('documentsToPush', 'bob')).map((doc) => doc.id)).toEqual(['b1']);
});

test('an account signed out stays signed out after its files are removed', async ({ tabs }) => {
  const a = await signedIn(tabs);
  await write(a);
  await a.fire('out', 'signOut');
  expect(await a.settled('out')).toMatchObject({ ok: true });
  await a.close();

  const b = await tabs.openApp('/', { hidden: true, user: 'bob' });
  await b.holds();

  expect(await b.read('signedOutAccounts')).toEqual(['alice']);
  await expect(b.write('createNote', 'alice', 'late', note('Late', ''))).rejects.toThrow('This account is signed out in this browser.');
});

const databaseLocks = (tab: AppTab, name: string) =>
  tab.page.evaluate(async (prefix) => {
    const { held = [] } = await navigator.locks.query();
    return held.map((lock) => lock.name).filter((lock) => lock?.startsWith(prefix));
  }, `${name}-database`);

test('a sign-out cut short at any point is finished by the next tab, or never began', async ({ baseURL, context, tabs }) => {
  test.setTimeout(240_000);
  const removal = async (crash: number) => {
    const a = await tabs.openApp('/', { user: 'alice' });
    await a.holds();
    for (const user of ['alice', 'bob']) await a.write('signInAccount' as never, ...([user, Date.now(), []] as never[]));
    await a.write('createNote', 'bob', `b${crash}`, note('Written by Bob', 'Never sent'));
    await a.write('createNote', 'alice', `n${crash}`, note(kept.note, `${kept.note}. `.repeat(1500)));
    await a.test(`crash:${crash}`);
    return a;
  };

  const whole = await removal(Infinity);
  await whole.write('removeAccount' as never, 'alice' as never);
  const { fileChanges } = (await whole.test('status')) as Status;
  await whole.close();
  expect(fileChanges).toBeGreaterThan(0);

  const points = 12;
  const outcomes = new Set<string>();
  for (let point = 0; point < points; point++) {
    const crash = 1 + Math.round((point * (fileChanges - 1)) / (points - 1));
    const a = await removal(crash);
    void a.write('removeAccount' as never, 'alice' as never).catch(() => {});
    // The browser lets a worker's locks go once it has ended.
    await expect.poll(() => databaseLocks(a, tabs.name), `at change ${crash} of ${fileChanges}`).toEqual([]);
    await a.close();

    const next = await tabs.openApp('/', { user: 'bob' });
    await next.holds();
    expect(await next.read('getDocument', 'bob', `b${crash}`), `at change ${crash} of ${fileChanges}`).toMatchObject({ title: 'Written by Bob' });
    const signedOut = (await next.read('signedOutAccounts')).includes('alice');
    const found = await left({ context, baseURL, tabs }, [kept.note]);
    expect(found, `at change ${crash} of ${fileChanges}`).toEqual(signedOut ? [] : [kept.note]);
    outcomes.add(signedOut ? 'finished' : 'never began');
    // Each round starts with as much to remove as the first, so its changes to the files are the same.
    for (const user of ['alice', 'bob']) await next.write('removeAccount' as never, user as never);
    await next.close();
  }
  expect([...outcomes].sort()).toEqual(['finished', 'never began']);
});
