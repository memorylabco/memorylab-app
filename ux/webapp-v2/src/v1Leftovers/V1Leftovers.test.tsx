import type { ContentDocument } from '@memorylab/core';
import { documentsToPush, getDocument, storePull } from '@memorylab/storage';
import { IDBFactory } from 'fake-indexeddb';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { finishFirstSync } from '../sync/syncStatus';
import { FakeFirebase } from '../test/fakeFirebase';
import { closeApps, currentPath, findApp, openApp, queryApp } from '../test/renderApp';
import { testStorage } from '../test/testStorage';
import { databaseNames, inIndexedDB, v1Browser, v1GuestSession, v1SignInOverGuest, openV1, v1Notes, writeInOpenV1 } from '../test/v1Browser';

const offerHeading = 'Notes from the old Memory Lab';

/** A browser where ada is signed in to v2, with the server's copy of her account. */
function v2Browser(options: { firstSyncFinished?: boolean } = {}) {
  const firebase = new FakeFirebase({ signedInAs: 'ada@example.com', restoredBeforeSubscribing: true });
  let ada = '';
  firebase.onUserChanged((user) => (ada = user!.id))();
  return { firebase, ada, ...testStorage(options) };
}

const serverCopy = (userId: string, id: string, fields: Record<string, unknown>): ContentDocument => ({
  id,
  userId,
  contentType: 'note',
  createdAt: 100,
  updatedAt: 100,
  _deleted: false,
  serverEtag: `"${id}-etag"`,
  ...fields,
});

/** ada's account on the server: a deck, and two notes in it. */
const adasAccount = (ada: string) => [
  serverCopy(ada, 'biology', { contentType: 'deck', title: 'Biology' }),
  serverCopy(ada, 'cells', { title: 'Cells', content: 'The unit of life', topicId: 'biology' }),
  serverCopy(ada, 'mitosis', { title: 'Mitosis', content: 'Cell division', topicId: 'biology' }),
];

const offered = () => within(screen.getByRole('list', { name: 'Notes' })).getAllByRole('checkbox');

afterEach(() => {
  closeApps();
  vi.unstubAllGlobals();
  localStorage.clear();
});

test('offers the guest notes v1 kept in this browser, with their decks', async () => {
  const v2 = v2Browser();
  const v1 = await v1Browser();
  v1GuestSession('guest-1');
  await v1.insert({ id: 'spanish', userId: 'guest-1', contentType: 'deck', title: 'Spanish' });
  await v1.insert({ id: 'hola', userId: 'guest-1', contentType: 'note', title: 'Hola', content: 'Hello', topicId: 'spanish' });
  await v1.insert({ id: 'adios', userId: 'guest-1', contentType: 'note', title: 'Adiós', content: 'Goodbye' });
  await v1.close();

  openApp('/', v2.firebase, v2.storage);

  expect(await screen.findByRole('heading', { name: offerHeading })).toBeInTheDocument();
  expect(offered().map((box) => box.getAttribute('aria-label'))).toEqual(['Adiós', 'Hola']);
  expect(screen.getByRole('listitem', { name: 'Hola' })).toHaveTextContent('Spanish');
  expect(screen.getByRole('listitem', { name: 'Adiós' })).toHaveTextContent('Ungrouped');
  expect(queryApp()).not.toBeInTheDocument();
});

test('offers the notes v1 edited later than the account’s copy, and not those it sent or another account’s', async () => {
  const v2 = v2Browser();
  storePull(v2.db, v2.ada, adasAccount(v2.ada), { token: 'ada' });
  const v1 = await v1Browser();
  await v1.sync(v2.ada, adasAccount(v2.ada));
  await v1.edit('cells', { title: 'Cells, edited offline' });
  await v1.sync('bob', [serverCopy('bob', 'bobs', { title: 'Bob’s note' })]);
  await v1.edit('bobs', { title: 'Bob’s note, edited offline' });
  await v1.insert({ id: 'new', userId: v2.ada, contentType: 'note', title: 'Written offline', content: '', topicId: 'biology' });
  await v1.close();

  openApp('/', v2.firebase, v2.storage);

  await screen.findByRole('heading', { name: offerHeading });
  expect(offered().map((box) => box.getAttribute('aria-label'))).toEqual(['Cells, edited offline', 'Written offline']);
  expect(screen.getByRole('listitem', { name: 'Cells, edited offline' })).toHaveTextContent('Biology');
});

test('doesn’t offer a note v1 deleted, or one the account has changed since', async () => {
  const v2 = v2Browser();
  const v1 = await v1Browser();
  await v1.sync(v2.ada, adasAccount(v2.ada));
  await v1.edit('cells', { title: 'Cells, edited offline' });
  v1GuestSession('guest-1');
  await v1.insert({ id: 'gone', userId: 'guest-1', contentType: 'note', title: 'Deleted as a guest', content: '' });
  await v1.remove('gone');
  await v1.insert({ id: 'kept', userId: 'guest-1', contentType: 'note', title: 'Kept as a guest', content: '' });
  await v1.close();
  // Edited on another device after v1's edit.
  const later = { title: 'Cells, from the phone', updatedAt: Date.now() + 1000 };
  storePull(v2.db, v2.ada, adasAccount(v2.ada).map((doc) => (doc.id === 'cells' ? { ...doc, ...later } : doc)), { token: 'ada' });

  openApp('/', v2.firebase, v2.storage);

  await screen.findByRole('heading', { name: offerHeading });
  expect(offered().map((box) => box.getAttribute('aria-label'))).toEqual(['Kept as a guest']);
});

test('waits for the account’s first sync, so the notes it already has aren’t offered', async () => {
  const v2 = v2Browser({ firstSyncFinished: false });
  const v1 = await v1Browser();
  await v1.sync(v2.ada, adasAccount(v2.ada));
  await v1.edit('cells', { title: 'Cells, edited offline' });
  await v1.close();
  openApp('/', v2.firebase, v2.storage);
  await screen.findByRole('heading', { name: 'Getting your notes' });

  await act(async () => {
    await v2.storage.write('storePull', v2.ada, adasAccount(v2.ada), { token: 'ada' });
    finishFirstSync(v2.db, v2.ada);
    await v2.storage.write('storePull', v2.ada, [], { token: 'ada' });
  });

  await screen.findByRole('heading', { name: offerHeading });
  expect(offered().map((box) => box.getAttribute('aria-label'))).toEqual(['Cells, edited offline']);
});

test('saves the notes kept to the account, with their decks, for the next sync to send, and not the ones dropped', async () => {
  const user = userEvent.setup();
  const v2 = v2Browser();
  storePull(v2.db, v2.ada, adasAccount(v2.ada), { token: 'ada' });
  const v1 = await v1Browser();
  v1GuestSession('guest-1');
  await v1.insert({ id: 'spanish', userId: 'guest-1', contentType: 'deck', title: 'Spanish' });
  await v1.insert({ id: 'hola', userId: 'guest-1', contentType: 'note', title: 'Hola', content: 'Hello', topicId: 'spanish', tags: ['greeting'] });
  await v1.insert({ id: 'adios', userId: 'guest-1', contentType: 'note', title: 'Adiós', content: 'Goodbye', topicId: 'spanish' });
  await v1.sync(v2.ada, adasAccount(v2.ada));
  await v1.edit('cells', { title: 'Cells, edited offline' });
  await v1.close();
  openApp('/', v2.firebase, v2.storage);
  await screen.findByRole('heading', { name: offerHeading });

  await user.click(screen.getByRole('checkbox', { name: 'Adiós' }));
  await user.click(screen.getByRole('button', { name: 'Add 2 notes' }));

  await findApp();
  const sending = new Map(documentsToPush(v2.db, v2.ada).map((doc) => [doc.id, doc]));
  expect([...sending.keys()].sort()).toEqual(['cells', 'hola', 'spanish']);
  expect(sending.get('hola')).toMatchObject({ userId: v2.ada, title: 'Hola', content: 'Hello', topicId: 'spanish', tags: ['greeting'] });
  expect(sending.get('spanish')).toMatchObject({ userId: v2.ada, contentType: 'deck', title: 'Spanish' });
  // Sent with the ETag of the account's copy, which v1's edit is later than.
  expect(sending.get('cells')).toMatchObject({ title: 'Cells, edited offline', serverEtag: '"cells-etag"', topicId: 'biology' });
  expect(getDocument(v2.db, v2.ada, 'adios')).toBeUndefined();
});

test('once the person has chosen, deletes v1’s database and doesn’t offer the notes again', async () => {
  const user = userEvent.setup();
  const v2 = v2Browser();
  const v1 = await v1Browser();
  v1GuestSession('guest-1');
  await v1.insert({ id: 'hola', userId: 'guest-1', contentType: 'note', title: 'Hola', content: 'Hello' });
  await v1.close();
  openApp('/', v2.firebase, v2.storage);
  await screen.findByRole('heading', { name: offerHeading });

  await user.click(screen.getByRole('button', { name: 'Don’t add them' }));

  await findApp();
  expect(getDocument(v2.db, v2.ada, 'hola')).toBeUndefined();
  await waitFor(async () => expect(await databaseNames()).toEqual([]));
  closeApps();
  openApp('/', v2.firebase, v2.storage);
  await findApp();
  expect(screen.queryByRole('heading', { name: offerHeading })).not.toBeInTheDocument();
});

test('opens the app, offering nothing, in a browser without v1’s database', async () => {
  const v2 = v2Browser();
  vi.stubGlobal('indexedDB', new IDBFactory());

  openApp('/', v2.firebase, v2.storage);

  await findApp();
  expect(screen.queryByRole('heading', { name: offerHeading })).not.toBeInTheDocument();
});

test('deletes a v1 database with nothing left to offer, and opens the app', async () => {
  const v2 = v2Browser();
  storePull(v2.db, v2.ada, adasAccount(v2.ada), { token: 'ada' });
  const v1 = await v1Browser();
  await v1.sync(v2.ada, adasAccount(v2.ada));
  await v1.close();
  expect(await databaseNames()).not.toEqual([]);

  openApp('/', v2.firebase, v2.storage);

  await findApp();
  expect(screen.queryByRole('heading', { name: offerHeading })).not.toBeInTheDocument();
  await waitFor(async () => expect(await databaseNames()).toEqual([]));
});

test('offers no notes of an account v1 never synced, only the guest’s and the signed-in account’s', async () => {
  const v2 = v2Browser();
  const v1 = await v1Browser();
  v1GuestSession('guest-1');
  await v1.insert({ id: 'hola', userId: 'guest-1', contentType: 'note', title: 'Hola', content: 'Hello' });
  await v1.insert({ id: 'carols', userId: 'carol', contentType: 'note', title: 'Carol’s note', content: 'Private' });
  await v1.insert({ id: 'mine', userId: v2.ada, contentType: 'note', title: 'Written offline', content: '' });
  await v1.close();

  openApp('/', v2.firebase, v2.storage);

  await screen.findByRole('heading', { name: offerHeading });
  expect(offered().map((box) => box.getAttribute('aria-label'))).toEqual(['Hola', 'Written offline']);
});

test('offers the notes of the guest an account signed in over, while v1 waited to ask about them', async () => {
  const v2 = v2Browser();
  const v1 = await v1Browser();
  await v1.insert({ id: 'hola', userId: 'guest-1', contentType: 'note', title: 'Hola', content: 'Hello' });
  v1SignInOverGuest('guest-1', 'bob');
  await v1.close();

  openApp('/', v2.firebase, v2.storage);

  await screen.findByRole('heading', { name: offerHeading });
  expect(offered().map((box) => box.getAttribute('aria-label'))).toEqual(['Hola']);
});

test('a choice in one tab takes the offer away in the others, and adds nothing more from them', async () => {
  const user = userEvent.setup();
  const v2 = v2Browser();
  const v1 = await v1Browser();
  v1GuestSession('guest-1');
  await v1.insert({ id: 'hola', userId: 'guest-1', contentType: 'note', title: 'Hola', content: 'Hello' });
  await v1.close();
  const first = openApp('/', v2.firebase, v2.storage);
  const second = openApp('/', v2.firebase, v2.storage);
  await within(first.container).findByRole('heading', { name: offerHeading });
  await within(second.container).findByRole('heading', { name: offerHeading });

  await user.click(within(first.container).getByRole('button', { name: 'Don’t add them' }));

  await waitFor(() => expect(within(second.container).queryByRole('heading', { name: offerHeading })).not.toBeInTheDocument());
  expect(getDocument(v2.db, v2.ada, 'hola')).toBeUndefined();
});

test('once the person has chosen, opens the app while v1’s database waits to be deleted', async () => {
  const user = userEvent.setup();
  const v2 = v2Browser();
  const v1 = await v1Browser();
  v1GuestSession('guest-1');
  await v1.insert({ id: 'hola', userId: 'guest-1', contentType: 'note', title: 'Hola', content: 'Hello' });
  await v1.close();
  // A v1 tab still open, which holds off the deletion.
  const open = indexedDB.open('rxdb-dexie-memorylab--0--content');
  const held = await new Promise<IDBDatabase>((resolve) => (open.onsuccess = () => resolve(open.result)));
  openApp('/', v2.firebase, v2.storage);
  await screen.findByRole('heading', { name: offerHeading });
  await user.click(screen.getByRole('button', { name: 'Don’t add them' }));
  await findApp();
  closeApps();

  openApp('/', v2.firebase, v2.storage);

  await findApp();
  expect(screen.queryByRole('heading', { name: offerHeading })).not.toBeInTheDocument();
  held.close();
});

test('a tab still finding the notes when another tab chooses doesn’t offer them', async () => {
  const user = userEvent.setup();
  const v2 = v2Browser();
  const v1 = await v1Browser();
  v1GuestSession('guest-1');
  await v1.insert({ id: 'hola', userId: 'guest-1', contentType: 'note', title: 'Hola', content: 'Hello' });
  await v1.close();
  const first = openApp('/', v2.firebase, v2.storage);
  await within(first.container).findByRole('heading', { name: offerHeading });
  const release = v2.holdReads('v1Offer');
  const second = openApp('/', v2.firebase, v2.storage);
  await waitFor(() => expect(release.waiting()).toBeGreaterThan(0));

  await user.click(within(first.container).getByRole('button', { name: 'Don’t add them' }));
  await waitFor(async () => expect(await databaseNames()).toEqual([]));
  release();

  await waitFor(() => expect(within(second.container).getByRole('navigation', { name: 'Main' })).toBeInTheDocument());
  expect(within(second.container).queryByRole('heading', { name: offerHeading })).not.toBeInTheDocument();
});

test('of two tabs choosing at once, only the first choice is kept', async () => {
  const user = userEvent.setup();
  const v2 = v2Browser();
  const v1 = await v1Browser();
  v1GuestSession('guest-1');
  await v1.insert({ id: 'hola', userId: 'guest-1', contentType: 'note', title: 'Hola', content: 'Hello' });
  await v1.close();
  const first = openApp('/', v2.firebase, v2.storage);
  const second = openApp('/', v2.firebase, v2.storage);
  await within(first.container).findByRole('heading', { name: offerHeading });
  await within(second.container).findByRole('heading', { name: offerHeading });
  const release = v2.hold();

  await user.click(within(first.container).getByRole('button', { name: 'Don’t add them' }));
  await user.click(within(second.container).getByRole('button', { name: 'Add 1 note' }));
  release();

  await waitFor(() => expect(within(second.container).getByRole('navigation', { name: 'Main' })).toBeInTheDocument());
  expect(getDocument(v2.db, v2.ada, 'hola')).toBeUndefined();
});

describe('a browser v1 kept another person’s notes in', () => {
  /** The same browser, where bob signs in to v2 once ada has gone. */
  function sharedBrowser() {
    const v2 = v2Browser();
    const bobsFirebase = v2.firebase.separate({ signedInAs: 'bob@example.com', restoredBeforeSubscribing: true });
    let bob = '';
    bobsFirebase.onUserChanged((user) => (bob = user!.id))();
    const bobSignsIn = () => {
      closeApps();
      openApp('/', bobsFirebase, v2.storage);
    };
    return { ...v2, bob, bobSignsIn };
  }

  const bobsNote = (bob: string) => ({ id: 'bobs', userId: bob, contentType: 'note', title: 'Bob’s, never sent', content: '' });
  const titles = () => offered().map((box) => box.getAttribute('aria-label'));

  test('keeps them when the person signed in has nothing to choose, and offers them once their owner signs in', async () => {
    const v2 = sharedBrowser();
    storePull(v2.db, v2.ada, adasAccount(v2.ada), { token: 'ada' });
    const v1 = await v1Browser();
    await v1.sync(v2.ada, adasAccount(v2.ada));
    await v1.insert(bobsNote(v2.bob));
    await v1.close();

    openApp('/', v2.firebase, v2.storage);
    await findApp();
    await waitFor(async () => expect(await inIndexedDB()).not.toContain('Mitosis'));
    expect(await inIndexedDB()).toContain('Bob’s, never sent');

    v2.bobSignsIn();
    await screen.findByRole('heading', { name: offerHeading });
    expect(titles()).toEqual(['Bob’s, never sent']);
  });

  test.each([['Add 2 notes'], ['Don’t add them']])('keeps them after “%s”, deletes only what was offered, and the database once nobody’s are left', async (answer) => {
    const user = userEvent.setup();
    const v2 = sharedBrowser();
    const v1 = await v1Browser();
    v1GuestSession('guest-1');
    await v1.insert({ id: 'hola', userId: 'guest-1', contentType: 'note', title: 'Hola', content: '' });
    await v1.insert({ id: 'mine', userId: v2.ada, contentType: 'note', title: 'Written offline', content: '' });
    await v1.insert(bobsNote(v2.bob));
    await v1.close();
    openApp('/', v2.firebase, v2.storage);
    await screen.findByRole('heading', { name: offerHeading });
    expect(titles()).toEqual(['Hola', 'Written offline']);

    await user.click(screen.getByRole('button', { name: answer }));

    await findApp();
    await waitFor(async () => expect(await inIndexedDB()).not.toMatch(/Hola|Written offline/));
    expect(await inIndexedDB()).toContain('Bob’s, never sent');

    v2.bobSignsIn();
    await screen.findByRole('heading', { name: offerHeading });
    expect(titles()).toEqual(['Bob’s, never sent']);
    await user.click(screen.getByRole('button', { name: 'Add 1 note' }));
    await findApp();
    expect(getDocument(v2.db, v2.bob, 'bobs')).toMatchObject({ title: 'Bob’s, never sent' });
    await waitFor(async () => expect(await databaseNames()).toEqual([]));
  });

  test.each<[string, (v1: IDBDatabase, write: () => Promise<void>) => void]>([
    ['before its tab closes', (v1, write) => void setTimeout(() => void write().then(() => v1.close()), 300)],
    ['as its tab gives the database up', (v1, write) => (v1.onversionchange = () => (void write(), v1.close()))],
  ])('keeps one v1 writes after the last of the others’ has gone, %s', async (_, writes) => {
    const v2 = sharedBrowser();
    const v1 = await v1Browser();
    await v1.insert({ id: 'mine', userId: v2.ada, contentType: 'note', title: 'Written offline', content: '' });
    await v1.close();
    openApp('/', v2.firebase, v2.storage);
    await screen.findByRole('heading', { name: offerHeading });
    const held = await openV1();
    let written!: () => void;
    const done = new Promise<void>((resolve) => (written = resolve));
    writes(held, () => writeInOpenV1(bobsNote(v2.bob), held).then(written));

    await userEvent.click(screen.getByRole('button', { name: 'Don’t add them' }));
    await findApp();
    await done;
    await new Promise((resolve) => setTimeout(resolve, 100));

    v2.bobSignsIn();
    await screen.findByRole('heading', { name: offerHeading });
    expect(titles()).toEqual(['Bob’s, never sent']);
  });

  /** ada's browser with one unsent note of hers, once she has turned it down and v1's database is going. */
  async function lastOneGoes() {
    const v2 = sharedBrowser();
    const v1 = await v1Browser();
    await v1.insert({ id: 'mine', userId: v2.ada, contentType: 'note', title: 'Written offline', content: '' });
    await v1.close();
    openApp('/', v2.firebase, v2.storage);
    await screen.findByRole('heading', { name: offerHeading });
    return { ...v2, turnDown: () => userEvent.click(screen.getByRole('button', { name: 'Don’t add them' })) };
  }

  test('keeps one v1 writes in a database it makes again once the last has gone', async () => {
    const v2 = await lastOneGoes();
    const list = indexedDB.databases.bind(indexedDB);
    let made = false;
    vi.spyOn(indexedDB, 'databases').mockImplementation(async () => {
      if (!made && !(await list()).some(({ name }) => name === v1Notes)) {
        made = true;
        const open = indexedDB.open(v1Notes, 10);
        open.onupgradeneeded = () => open.result.createObjectStore('docs', { keyPath: 'id' });
        await new Promise((resolve) => (open.onsuccess = resolve));
        await writeInOpenV1(bobsNote(v2.bob), open.result);
        open.result.close();
      }
      return list();
    });

    await v2.turnDown();
    await findApp();
    await waitFor(() => expect(made).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 100));

    v2.bobSignsIn();
    await screen.findByRole('heading', { name: offerHeading });
    expect(titles()).toEqual(['Bob’s, never sent']);
  });

  test('takes no write from v1 that would go with its database', async () => {
    const v2 = await lastOneGoes();
    const open = indexedDB.open.bind(indexedDB);
    const write = vi.fn();
    vi.spyOn(indexedDB, 'open').mockImplementation((name, version) => {
      const request = open(name, version);
      // As Dexie opens the version it finds when its own is too early, just before v2 deletes the database.
      if (version && name === v1Notes) {
        request.addEventListener('success', () => {
          const again = open(name);
          again.onsuccess = () => {
            const db = again.result;
            db.onversionchange = () => db.close();
            if (!db.objectStoreNames.contains('docs')) write('refused');
            else void writeInOpenV1(bobsNote(v2.bob), db).then(() => write('taken'));
          };
        });
      }
      return request;
    });

    await v2.turnDown();
    await findApp();

    await waitFor(() => expect(write).toHaveBeenCalled());
    expect(write).toHaveBeenCalledWith('refused');
    await waitFor(async () => expect(await databaseNames()).toEqual([]));
  });

  test.each([['Add 1 note'], ['Don’t add them']])('offers a guest’s note to nobody after “%s”, though it couldn’t be deleted then', async (answer) => {
    const v2 = sharedBrowser();
    const v1 = await v1Browser();
    v1GuestSession('guest-1');
    await v1.insert({ id: 'hola', userId: 'guest-1', contentType: 'note', title: 'Hola', content: '' });
    await v1.close();
    openApp('/', v2.firebase, v2.storage);
    await screen.findByRole('heading', { name: offerHeading });
    const failing = vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      throw new DOMException('The disk is failing', 'UnknownError');
    });
    await userEvent.click(screen.getByRole('button', { name: answer }));
    await findApp();
    failing.mockRestore();
    expect(await inIndexedDB()).toContain('Hola');

    v2.bobSignsIn();

    await findApp();
    expect(getDocument(v2.db, v2.bob, 'hola')).toBeUndefined();
    await waitFor(async () => expect(await databaseNames()).toEqual([]));
  });

  test('keeps where their Study AI threads had got to, and deletes that of the person who chose', async () => {
    const v2 = sharedBrowser();
    const v1 = await v1Browser();
    await v1.insert({ id: 'adas-thread', userId: v2.ada, contentType: 'thread', name: 'Cells' });
    await v1.insert({ id: 'bobs-thread', userId: v2.bob, contentType: 'thread', name: 'Osmosis' });
    await v1.checkpoint('adas-thread');
    await v1.checkpoint('bobs-thread');
    await v1.close();

    openApp('/', v2.firebase, v2.storage);

    await findApp();
    await waitFor(async () => expect(await inIndexedDB()).not.toContain('adas-thread'));
    expect(await inIndexedDB()).toContain('{\\"of\\":\\"bobs-thread\\"}');
  });

  test('offers them though a release before recorded one choice for the whole browser', async () => {
    const v2 = sharedBrowser();
    v2.db.run(sql`create table if not exists v1_leftovers_chosen (chosen integer primary key)`);
    v2.db.run(sql`insert into v1_leftovers_chosen (chosen) values (1)`);
    const v1 = await v1Browser();
    await v1.insert(bobsNote(v2.bob));
    await v1.close();

    v2.bobSignsIn();

    await screen.findByRole('heading', { name: offerHeading });
  });
});

describe('a note written in a tab with v1 still open', () => {
  /** ada's browser once she has turned down what v1 left, where v1's database stays for someone else's note. */
  async function chosen(whileOffered = async (_ada: string) => {}) {
    const user = userEvent.setup();
    const v2 = v2Browser();
    const v1 = await v1Browser();
    // Synced from a device whose clock runs ahead.
    const ahead = serverCopy(v2.ada, 'ahead', { title: 'From the phone', updatedAt: Date.now() + 1_000_000 });
    storePull(v2.db, v2.ada, [ahead], { token: 'ada' });
    await v1.sync(v2.ada, [ahead]);
    await v1.insert({ id: 'mine', userId: v2.ada, contentType: 'note', title: 'Written offline', content: '' });
    await v1.insert({ id: 'bobs', userId: 'bob', contentType: 'note', title: 'Bob’s', content: '' });
    await v1.close();
    openApp('/', v2.firebase, v2.storage);
    await screen.findByRole('heading', { name: offerHeading });
    await whileOffered(v2.ada);
    await user.click(screen.getByRole('button', { name: 'Don’t add them' }));
    await findApp();
    await waitFor(async () => expect(await inIndexedDB()).not.toContain('Written offline'));
    return v2;
  }

  const later = (userId: string) => writeInOpenV1({ id: 'later', userId, contentType: 'note', title: 'Written since', content: '' });

  test.each([
    ['after the person chose', async () => {}, later],
    ['while the others were offered', later, async () => {}],
  ])('%s is offered the next time, and not the ones turned down', async (_, during, after) => {
    const v2 = await chosen(during);
    await after(v2.ada);
    closeApps();

    openApp('/', v2.firebase, v2.storage);

    await screen.findByRole('heading', { name: offerHeading });
    expect(offered().map((box) => box.getAttribute('aria-label'))).toEqual(['Written since']);
  });
});

describe('a page v1 never sent', () => {
  const text = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Rome and Carthage' }] }] };
  const addOffered = async (button: string) => {
    await userEvent.click(screen.getByRole('button', { name: button }));
    await findApp();
  };

  test('is offered beside the notes, and once added is sent, with its topic, and opens', async () => {
    const v2 = v2Browser();
    const v1 = await v1Browser();
    v1GuestSession('guest-1');
    await v1.insert({ id: 'history', userId: 'guest-1', contentType: 'topic', title: 'History' });
    await v1.insert({ id: 'wars', userId: 'guest-1', contentType: 'page', title: 'The Punic Wars', content: text, topicId: 'history' });
    await v1.insert({ id: 'plain', userId: v2.ada, contentType: 'page', title: '', content: null, topicId: 'gone' });
    await v1.insert({ id: 'hola', userId: 'guest-1', contentType: 'note', title: 'Hola', content: '' });
    await v1.close();
    openApp('/', v2.firebase, v2.storage);

    await screen.findByRole('heading', { name: 'Notes and pages from the old Memory Lab' });
    expect(screen.getByText(/This browser kept 1 note and 2 pages that never reached your account/)).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Notes and pages' })).getAllByRole('checkbox').map((box) => box.getAttribute('aria-label'))).toEqual(['Hola', 'The Punic Wars', 'Untitled page']);
    expect(screen.getByRole('listitem', { name: 'The Punic Wars' })).toHaveTextContent(/Page$/);
    await addOffered('Add 1 note and 2 pages');

    const sending = new Map(documentsToPush(v2.db, v2.ada).map((doc) => [doc.id, doc]));
    expect([...sending.keys()].sort()).toEqual(['history', 'hola', 'plain', 'wars']);
    expect(sending.get('wars')).toMatchObject({ userId: v2.ada, contentType: 'page', title: 'The Punic Wars', content: text, topicId: 'history' });
    expect(sending.get('plain')).toMatchObject({ topicId: null });
    await userEvent.click(await within(screen.getByRole('navigation', { name: 'Main' })).findByRole('link', { name: 'The Punic Wars' }));
    expect(await screen.findByRole('textbox', { name: 'Page' })).toHaveTextContent('Rome and Carthage');
  });

  test('alone is offered by itself, and turned down is not added, and is deleted', async () => {
    const v2 = v2Browser();
    const v1 = await v1Browser();
    await v1.insert({ id: 'wars', userId: v2.ada, contentType: 'page', title: 'The Punic Wars', content: text });
    await v1.close();
    openApp('/', v2.firebase, v2.storage);

    await screen.findByRole('heading', { name: 'Pages from the old Memory Lab' });
    expect(screen.getByRole('button', { name: 'Add 1 page' })).toBeInTheDocument();
    await addOffered('Don’t add them');

    expect(getDocument(v2.db, v2.ada, 'wars')).toBeUndefined();
    await waitFor(async () => expect(await databaseNames()).toEqual([]));
  });

  test('is not offered where the account has it as late', async () => {
    const v2 = v2Browser();
    const page = serverCopy(v2.ada, 'wars', { contentType: 'page', title: 'The Punic Wars', content: text });
    storePull(v2.db, v2.ada, [page], { token: 'ada' });
    const v1 = await v1Browser();
    await v1.sync(v2.ada, [page]);
    await v1.close();

    openApp('/', v2.firebase, v2.storage);

    await findApp();
    await waitFor(async () => expect(await databaseNames()).toEqual([]));
  });
});

describe('a v1 database emptied in a tab that closed before deleting it', () => {
  const emptied = async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    await new Promise((resolve) => (indexedDB.open(v1Notes, 11).onsuccess = (event) => ((event.target as IDBOpenDBRequest).result.close(), resolve(null))));
  };

  test('is deleted the next time v2 opens', async () => {
    const v2 = v2Browser();
    await emptied();

    openApp('/', v2.firebase, v2.storage);

    await findApp();
    await waitFor(async () => expect(await databaseNames()).toEqual([]));
  });

  test('is nothing to ask about on signing out of “Getting your notes”', async () => {
    const v2 = v2Browser({ firstSyncFinished: false });
    await emptied();
    openApp('/', v2.firebase, v2.storage);
    await screen.findByRole('heading', { name: 'Getting your notes' });

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    await waitFor(() => expect(currentPath()).toBe('/login'));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });
});
