import type { ContentDocument } from '@memorylab/core';
import { storePull } from '@memorylab/storage';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBDatabase } from 'fake-indexeddb';
import { afterEach, expect, test, vi } from 'vitest';

import { finishFirstSync } from '../sync/syncStatus';
import { FakeFirebase } from '../test/fakeFirebase';
import { closeApps, currentPath, openApp } from '../test/renderApp';
import { testStorage } from '../test/testStorage';
import { databaseNames, inIndexedDB, v1Browser, v1GuestSession } from '../test/v1Browser';
import { v1Content } from './v1Database';

type V1 = Awaited<ReturnType<typeof v1Browser>>;

/** A browser v1 was used in, where ada has signed in to v2 and her first sync is under way. */
async function gettingNotes(leave: (v1: V1, ada: string) => Promise<void>) {
  const firebase = new FakeFirebase({ signedInAs: 'ada@example.com', restoredBeforeSubscribing: true });
  let ada = '';
  firebase.onUserChanged((user) => (ada = user!.id))();
  const browser = testStorage({ firstSyncFinished: false });
  const v1 = await v1Browser();
  await leave(v1, ada);
  await v1.close();
  const user = userEvent.setup();
  openApp('/', firebase, browser.storage);
  await screen.findByRole('heading', { name: 'Getting your notes' });
  const signOut = () => user.click(screen.getByRole('button', { name: 'Sign out' }));
  return { firebase, ada, user, signOut, ...browser };
}

const guestNote = (v1: V1, id: string, title = id) => v1.insert({ id, userId: 'guest-1', contentType: 'note', title, content: `${title}, as a guest` });
const serverCopy = (userId: string, id: string): ContentDocument => ({ id, userId, contentType: 'note', title: id, createdAt: 100, updatedAt: 100, _deleted: false });

const stay = 'Stay and finish';
const discard = 'Delete them and sign out';

afterEach(() => {
  closeApps();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

test('says how many of a guest’s notes are only in this browser, and staying keeps them and the sign-in', async () => {
  const v2 = await gettingNotes(async (v1) => {
    v1GuestSession('guest-1');
    await guestNote(v1, 'hola');
    await guestNote(v1, 'adios');
  });

  await v2.signOut();

  const question = await screen.findByRole('alertdialog', { name: '2 notes are only in this browser' });
  await v2.user.click(within(question).getByRole('button', { name: stay }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  expect(v2.firebase.signedIn).not.toBeNull();
  expect(await inIndexedDB()).toContain('hola, as a guest');

  await act(async () => {
    finishFirstSync(v2.db, v2.ada);
    await v2.storage.write('storePull', v2.ada, [], { token: 'ada' });
  });
  expect(await screen.findByRole('heading', { name: 'Notes from the old Memory Lab' })).toBeInTheDocument();
});

test('deletes them from the browser and signs out, once the person chooses that', async () => {
  const v2 = await gettingNotes(async (v1) => {
    v1GuestSession('guest-1');
    await guestNote(v1, 'hola');
  });
  await v2.signOut();
  const question = await screen.findByRole('alertdialog', { name: '1 note is only in this browser' });
  expect(await inIndexedDB()).toContain('hola, as a guest');

  await v2.user.click(within(question).getByRole('button', { name: 'Delete it and sign out' }));

  await waitFor(() => expect(currentPath()).toBe('/login'));
  expect(v2.firebase.signedIn).toBeNull();
  expect(await inIndexedDB()).not.toContain('hola');
});

test('gives no number for the account’s own notes, as it can’t tell yet which the account has', async () => {
  const v2 = await gettingNotes(async (v1, ada) => {
    await v1.sync(ada, [serverCopy(ada, 'cells'), serverCopy(ada, 'mitosis')]);
    await v1.edit('cells', { title: 'Cells, edited offline' });
  });

  await v2.signOut();

  const question = await screen.findByRole('alertdialog', { name: 'Some notes may be only in this browser' });
  expect(question).not.toHaveTextContent(/\d/);
  await v2.user.click(within(question).getByRole('button', { name: discard }));
  await waitFor(() => expect(currentPath()).toBe('/login'));
  expect(await inIndexedDB()).not.toMatch(/cells|mitosis/i);
});

test('gives the guest’s number as the least, when the account’s own notes may be only here too', async () => {
  const v2 = await gettingNotes(async (v1, ada) => {
    v1GuestSession('guest-1');
    await guestNote(v1, 'hola');
    await v1.insert({ id: 'mine', userId: ada, contentType: 'note', title: 'Written offline', content: '' });
  });

  await v2.signOut();

  const question = await screen.findByRole('alertdialog', { name: 'At least 1 note is only in this browser' });
  expect(question).toHaveAccessibleDescription(/whether your account has the others isn’t known/);
});

test.each([
  ['has', {}],
  ['deleted since', { _deleted: true, updatedAt: 200 }],
])('asks too when v1 left only notes the account %s, as their text is still in this browser', async (_, since) => {
  const v2 = await gettingNotes(async (v1, ada) => v1.sync(ada, [serverCopy(ada, 'cells')]));
  storePull(v2.db, v2.ada, [{ ...serverCopy(v2.ada, 'cells'), ...since }], { token: 'some' });

  await v2.signOut();

  const question = await screen.findByRole('alertdialog', { name: 'Your notes from the old Memory Lab are still in this browser' });
  expect(question).toHaveAccessibleDescription(/^There’s nothing in them to add to your account\./);
  await v2.user.click(within(question).getByRole('button', { name: discard }));
  await waitFor(() => expect(currentPath()).toBe('/login'));
  expect(await inIndexedDB()).not.toContain('cells');
});

test('deletes the notes even while a tab with v1 open holds its database', async () => {
  const v2 = await gettingNotes(async (v1) => {
    v1GuestSession('guest-1');
    await guestNote(v1, 'hola');
  });
  const open = indexedDB.open('rxdb-dexie-memorylab--0--content');
  const held = await new Promise<IDBDatabase>((resolve) => (open.onsuccess = () => resolve(open.result)));
  await v2.signOut();

  await v2.user.click(await screen.findByRole('button', { name: 'Delete it and sign out' }));

  await waitFor(() => expect(currentPath()).toBe('/login'));
  const read = held.transaction('docs').objectStore('docs').getAll();
  expect(await new Promise((resolve) => (read.onsuccess = () => resolve(read.result)))).toEqual([]);
  held.close();
});

test('leaves someone else’s notes for them, and offers them when they sign in', async () => {
  const v2 = await gettingNotes(async (v1, ada) => {
    v1GuestSession('guest-1');
    await guestNote(v1, 'hola');
    await v1.sync(ada, [serverCopy(ada, 'cells')]);
    await v1.sync('bob', [serverCopy('bob', 'bobs-sent')]);
    await v1.insert({ id: 'bobs', userId: 'bob', contentType: 'note', title: 'Bob’s, never sent', content: '' });
  });
  await v2.signOut();

  await v2.user.click(await screen.findByRole('button', { name: discard }));

  await waitFor(() => expect(currentPath()).toBe('/login'));
  const left = await inIndexedDB();
  expect(left).not.toMatch(/hola|cells/);
  expect((await v1Content('bob'))!.map((doc) => doc.id).sort()).toEqual(['bobs', 'bobs-sent']);
});

test('stays signed in when the notes can’t be deleted, and deletes them when asked again', async () => {
  const v2 = await gettingNotes(async (v1) => {
    v1GuestSession('guest-1');
    await guestNote(v1, 'hola');
  });
  await v2.signOut();
  const question = await screen.findByRole('alertdialog');
  const refuse = () => {
    throw new DOMException('The disk is failing', 'UnknownError');
  };
  const refused = [vi.spyOn(indexedDB, 'open').mockImplementation(refuse), vi.spyOn(indexedDB, 'deleteDatabase').mockImplementation(refuse)];

  await v2.user.click(within(question).getByRole('button', { name: 'Delete it and sign out' }));

  expect(await screen.findByText('Couldn’t sign out. Try again.')).toBeInTheDocument();
  expect(v2.firebase.signedIn).not.toBeNull();
  refused.forEach((spy) => spy.mockRestore());
  await v2.user.click(await screen.findByRole('button', { name: 'Delete it and sign out' }));
  await waitFor(() => expect(currentPath()).toBe('/login'));
  expect(await inIndexedDB()).not.toContain('hola');
});

test('asks again after deleting only some of what v1 kept, until all of it is gone', async () => {
  const v2 = await gettingNotes(async (v1, ada) => v1.sync(ada, [serverCopy(ada, 'cells')]));
  await v2.signOut();
  const { open } = indexedDB;
  // Beside the notes, RxDB keeps a copy of each one it synced.
  const synced = (name: string) => name.includes('rx-replication-meta');
  expect((await databaseNames()).some(synced)).toBe(true);
  const refused = [
    vi.spyOn(indexedDB, 'open').mockImplementation(function (this: IDBFactory, name, version) {
      if (synced(name)) throw new DOMException('The disk is failing', 'UnknownError');
      return open.call(indexedDB, name, version);
    }),
    vi.spyOn(indexedDB, 'deleteDatabase').mockImplementation(() => {
      throw new DOMException('The disk is failing', 'UnknownError');
    }),
  ];
  await v2.user.click(await screen.findByRole('button', { name: discard }));
  await screen.findByText('Couldn’t sign out. Try again.');
  refused.forEach((spy) => spy.mockRestore());
  await v2.user.click(screen.getByRole('button', { name: stay }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());

  await v2.signOut();
  await v2.user.click(await screen.findByRole('button', { name: discard }));

  await waitFor(() => expect(currentPath()).toBe('/login'));
  expect(await inIndexedDB()).not.toContain('cells');
});

test('leaves someone else’s notes when deleting this person’s fails part-way', async () => {
  const v2 = await gettingNotes(async (v1) => {
    v1GuestSession('guest-1');
    await guestNote(v1, 'hola');
    await v1.insert({ id: 'bobs', userId: 'bob', contentType: 'note', title: 'Bob’s, never sent', content: '' });
  });
  await v2.signOut();
  const { transaction } = IDBDatabase.prototype;
  const failing = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (this: IDBDatabase, stores, mode) {
    if (mode === 'readwrite') throw new DOMException('The disk is full', 'QuotaExceededError');
    return transaction.call(this, stores, mode);
  });

  await v2.user.click(await screen.findByRole('button', { name: 'Delete it and sign out' }));

  await screen.findByText('Couldn’t sign out. Try again.');
  failing.mockRestore();
  expect(v2.firebase.signedIn).not.toBeNull();
  expect(await inIndexedDB()).toMatch(/hola.*bobs|bobs.*hola/s);
});

test('leaves someone else’s notes when v1’s database fails to open just as this person’s are deleted', async () => {
  const v2 = await gettingNotes(async (v1) => {
    v1GuestSession('guest-1');
    await guestNote(v1, 'hola');
    await v1.insert({ id: 'bobs', userId: 'bob', contentType: 'note', title: 'Bob’s, never sent', content: '' });
  });
  await v2.signOut();
  const button = await screen.findByRole('button', { name: 'Delete it and sign out' });
  const failing = vi.spyOn(indexedDB, 'open').mockImplementation(() => {
    throw new DOMException('Try again', 'UnknownError');
  });

  await v2.user.click(button);

  await screen.findByText('Couldn’t sign out. Try again.');
  failing.mockRestore();
  expect(v2.firebase.signedIn).not.toBeNull();
  expect(await inIndexedDB()).toMatch(/hola.*bobs|bobs.*hola/s);
});

test.each<[string, string, string[], RegExp]>([
  ['a guest’s page alone', '1 page is only in this browser', ['page'], /^The old Memory Lab left it here/],
  ['a guest’s page and note', '1 note and 1 page are only in this browser', ['page', 'note'], /^The old Memory Lab left them here/],
])('asks about %s', async (_, title, kinds, description) => {
  const v2 = await gettingNotes(async (v1) => {
    v1GuestSession('guest-1');
    for (const contentType of kinds) await v1.insert({ id: contentType, userId: 'guest-1', contentType, title: `Written as a ${contentType}`, content: null });
  });

  await v2.signOut();

  const question = await screen.findByRole('alertdialog', { name: title });
  expect(question).toHaveAccessibleDescription(description);
  await v2.user.click(within(question).getByRole('button', { name: /^Delete (it|them) and sign out$/ }));
  await waitFor(() => expect(currentPath()).toBe('/login'));
  expect(await inIndexedDB()).not.toContain('Written as a');
});

test('asks about the account’s own pages, which may be in it already', async () => {
  const v2 = await gettingNotes(async (v1, ada) => v1.insert({ id: 'wars', userId: ada, contentType: 'page', title: 'The Punic Wars', content: null }));

  await v2.signOut();

  expect(await screen.findByRole('alertdialog', { name: 'Some pages may be only in this browser' })).toBeInTheDocument();
});

test('leaves notes that can’t be read where they are, whoever’s they are, and signs out once the person chooses that', async () => {
  const v2 = await gettingNotes(async (v1) => {
    v1GuestSession('guest-1');
    await guestNote(v1, 'hola');
    await v1.insert({ id: 'bobs', userId: 'bob', contentType: 'note', title: 'Bob’s, never sent', content: '' });
  });
  const unreadable = vi.spyOn(indexedDB, 'open').mockImplementation(() => {
    throw new DOMException('Try again', 'UnknownError');
  });

  await v2.signOut();

  const question = await screen.findByRole('alertdialog', { name: 'Notes from the old Memory Lab can’t be read' });
  expect(question).toHaveAccessibleDescription(/they stay in this browser/);
  await v2.user.click(within(question).getByRole('button', { name: 'Leave them and sign out' }));
  await waitFor(() => expect(currentPath()).toBe('/login'));
  unreadable.mockRestore();
  expect(await inIndexedDB()).toMatch(/hola.*bobs|bobs.*hola/s);
});

test.each<[string, (v1: V1, ada: string) => Promise<void>]>([
  ['v1 kept no notes', async () => {}],
  ['the only notes v1 kept are someone else’s', async (v1) => v1.insert({ id: 'bobs', userId: 'bob', contentType: 'note', title: 'Bob’s', content: '' })],
])('signs out at once where %s', async (_, leave) => {
  const v2 = await gettingNotes(leave);
  storePull(v2.db, v2.ada, [serverCopy(v2.ada, 'cells')], { token: 'some' });

  await v2.signOut();

  await waitFor(() => expect(currentPath()).toBe('/login'));
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
});
