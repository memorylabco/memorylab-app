import type { ContentDocument } from '@memorylab/core';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { finishFirstSync } from '../sync/syncStatus';
import { FakeFirebase } from '../test/fakeFirebase';
import { closeApps, currentPath, findApp, openApp, queryApp } from '../test/renderApp';
import { testStorage } from '../test/testStorage';

/** A browser where ada is signed in and her first sync hasn't finished. */
function newBrowser() {
  const firebase = new FakeFirebase({ signedInAs: 'ada@example.com', restoredBeforeSubscribing: true });
  let userId = '';
  firebase.onUserChanged((user) => (userId = user!.id))();
  const browser = testStorage({ firstSyncFinished: false });
  let saved = 0;
  const notes = (count: number) =>
    Array.from({ length: count }, () => {
      const id = `n${++saved}`;
      return { id, userId, contentType: 'note', title: id, content: '', createdAt: 1, updatedAt: 1, _deleted: false } as ContentDocument;
    });
  /** Stores a page of pulled items, as sync does, so every screen reads again. */
  const pull = (count: number) => act(() => browser.storage.write('storePull', userId, notes(count), { token: `save-${saved + count}` }));
  /** Records that the first sync caught up, as sync does after its last pull. */
  const finish = async () => {
    finishFirstSync(browser.db, userId);
    await pull(0);
  };
  return { firebase, userId, ...browser, pull, finish };
}

/** Records whether text ever showed, so a test can tell a screen never flashed. */
function watchFor(text: string) {
  const seen = { ever: false };
  const observer = new MutationObserver(() => {
    if (document.body.textContent?.includes(text)) seen.ever = true;
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  return { seen, stop: () => observer.disconnect() };
}

function setOnline(online: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
  window.dispatchEvent(new Event(online ? 'online' : 'offline'));
}

const count = () => screen.getByRole('status');

beforeEach(() => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
});

afterEach(() => {
  closeApps();
  vi.restoreAllMocks();
});

test('until the first sync in this browser finishes, shows how many items have arrived instead of the app', async () => {
  const browser = newBrowser();
  await browser.pull(2340);

  openApp('/notes', browser.firebase, browser.storage);

  expect(await screen.findByRole('heading', { name: 'Getting your notes' })).toBeInTheDocument();
  await waitFor(() => expect(count()).toHaveTextContent('2,340 items so far'));
  expect(screen.getByText(/This happens once in each browser/)).toBeInTheDocument();
  expect(queryApp()).not.toBeInTheDocument();

  await browser.pull(500);

  await waitFor(() => expect(count()).toHaveTextContent('2,840 items so far'));
  expect(queryApp()).not.toBeInTheDocument();
});

test('counts from nothing, item by item, not as a percentage', async () => {
  const browser = newBrowser();
  openApp('/', browser.firebase, browser.storage);
  await waitFor(() => expect(count()).toHaveTextContent('0 items so far'));

  await browser.pull(1);

  await waitFor(() => expect(count()).toHaveTextContent('1 item so far'));
  expect(count()).not.toHaveTextContent('%');
});

test('opens the app where it was asked for once the first sync has finished', async () => {
  const browser = newBrowser();
  await browser.pull(3);
  openApp('/notes', browser.firebase, browser.storage);
  await screen.findByRole('heading', { name: 'Getting your notes' });

  await browser.finish();

  await findApp();
  expect(screen.queryByRole('heading', { name: 'Getting your notes' })).not.toBeInTheDocument();
  expect(currentPath()).toBe('/notes');
});

test('opens straight to the app where the first sync finished before, even with nothing in the account', async () => {
  const browser = newBrowser();
  finishFirstSync(browser.db, browser.userId);
  const watch = watchFor('Getting your notes');

  openApp('/', browser.firebase, browser.storage);

  await findApp();
  watch.stop();
  expect(watch.seen.ever).toBe(false);
});

test('offline, says it is waiting for a connection, and goes back to getting notes once online', async () => {
  const browser = newBrowser();
  await browser.pull(12);
  openApp('/', browser.firebase, browser.storage);
  await screen.findByRole('heading', { name: 'Getting your notes' });

  act(() => setOnline(false));

  expect(await screen.findByRole('heading', { name: 'Waiting for a connection' })).toBeInTheDocument();
  expect(screen.getByText(/The rest download when you’re back online/)).toBeInTheDocument();
  expect(screen.getByText('Offline')).toBeInTheDocument();
  expect(count()).toHaveTextContent('12 items so far');

  act(() => setOnline(true));

  expect(await screen.findByRole('heading', { name: 'Getting your notes' })).toBeInTheDocument();
  expect(screen.queryByText('Offline')).not.toBeInTheDocument();
});

test('says who is signed in, and Sign out there deletes what has arrived and signs out', async () => {
  const user = userEvent.setup();
  const browser = newBrowser();
  await browser.pull(3);
  openApp('/', browser.firebase, browser.storage);
  expect(await screen.findByText(/Signed in as ada@example.com/)).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Sign out' }));

  await waitFor(() => expect(currentPath()).toBe('/login'));
  expect(browser.firebase.signedIn).toBeNull();
  expect(await browser.storage.read('syncStatus', browser.userId)).toMatchObject({ received: 0 });
});

test('with an edit unsent, Sign out there says it deletes only what has arrived, as v1’s notes can still be in the browser', async () => {
  const user = userEvent.setup();
  const browser = newBrowser();
  await browser.pull(3);
  await browser.storage.write('createNote', browser.userId, 'mine', { title: 'Mine', content: '', tags: [], topicId: null });
  openApp('/', browser.firebase, browser.storage);
  await screen.findByRole('heading', { name: 'Getting your notes' });

  await user.click(screen.getByRole('button', { name: 'Sign out' }));

  expect(await screen.findByRole('alertdialog')).toHaveAccessibleDescription(
    'Signing out deletes the notes downloaded so far. Wait a moment and it’ll be sent first, or sign out and lose it.',
  );
});

test('an account signed in over another in the same tab gets its own first sync, though the other’s had finished', async () => {
  const browser = newBrowser();
  finishFirstSync(browser.db, browser.userId);
  openApp('/', browser.firebase, browser.storage);
  await findApp();

  await act(() => browser.firebase.signInWithCustomToken(browser.firebase.issueCustomToken('bea@example.com')));

  expect(await screen.findByRole('heading', { name: 'Getting your notes' })).toBeInTheDocument();
  expect(queryApp()).not.toBeInTheDocument();
  expect(screen.getByText(/Signed in as bea@example.com/)).toBeInTheDocument();
});
