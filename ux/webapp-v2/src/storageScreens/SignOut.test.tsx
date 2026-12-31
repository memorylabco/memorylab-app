import { createNote, getDocument, storePush } from '@memorylab/storage';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { FakeFirebase } from '../test/fakeFirebase';
import { closeApps, currentPath, openApp } from '../test/renderApp';
import { testStorage } from '../test/testStorage';

const verbs = { title: 'Verbs', content: 'ser', tags: [], topicId: null };

/** Ada signed in, on the screen the profile button opens. */
async function signedIn({ lasting = true } = {}) {
  const firebase = new FakeFirebase({ signedInAs: 'ada@example.com', restoredBeforeSubscribing: true });
  let userId = '';
  firebase.onUserChanged((user) => (userId = user!.id))();
  const browser = testStorage({ lasting });
  const write = (id: string) => act(() => browser.storage.write('createNote', userId, id, { ...verbs, title: id }));
  /** Marks an edit as on the server, as a push does. */
  const send = async (id: string) => {
    const doc = await browser.storage.read('getDocument', userId, id);
    await act(() => browser.storage.write('storePush', userId, [doc!], []));
  };
  const notes = async () => (await browser.storage.read('allNotes', userId)).map((note) => note.id);
  const user = userEvent.setup();
  openApp('/', firebase, browser.storage);
  await user.click(await screen.findByRole('link', { name: 'Profile and settings' }));
  return { firebase, userId, user, write, send, notes, ...browser };
}

/** Records whether a warning ever opened, so a test can tell it never flashed. */
function watchForWarning() {
  const seen = { ever: false };
  const observer = new MutationObserver(() => {
    if (document.querySelector('[role="alertdialog"]')) seen.ever = true;
  });
  observer.observe(document.body, { childList: true, subtree: true });
  return seen;
}

function setOnline(online: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
  window.dispatchEvent(new Event(online ? 'online' : 'offline'));
}

const wait = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));
const warning = () => screen.getByRole('alertdialog');
const signOutButton = () => screen.getByRole('button', { name: 'Sign out' });

beforeEach(() => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
});

afterEach(() => {
  closeApps();
  vi.restoreAllMocks();
});

test('with every edit sent, Sign out signs out at once, without a warning, and deletes this browser’s copy', async () => {
  const app = await signedIn();
  await app.write('n1');
  await app.send('n1');
  const seen = watchForWarning();

  await app.user.click(signOutButton());

  await waitFor(() => expect(currentPath()).toBe('/login'));
  expect(await screen.findByRole('heading', { name: 'Sign in to Memory Lab' })).toBeInTheDocument();
  expect(screen.queryByText(/was deleted/)).not.toBeInTheDocument();
  expect(seen.ever).toBe(false);
  expect(app.firebase.signedIn).toBeNull();
  expect(await app.notes()).toEqual([]);
});

test('with an edit unsent, Sign out warns first, and Cancel keeps the user signed in with the edit', async () => {
  const app = await signedIn();
  await app.write('n1');

  await app.user.click(signOutButton());

  expect(await within(await screen.findByRole('alertdialog')).findByRole('heading', { name: '1 edit hasn’t reached your account' })).toBeInTheDocument();
  expect(warning()).toHaveTextContent(
    'Signing out deletes this browser’s copy of your notes. Wait a moment and it’ll be sent first, or sign out and lose it.',
  );
  expect(within(warning()).getAllByRole('button').map((button) => button.textContent)).toEqual([
    'Cancel',
    'Sign out anyway',
    'Send it, then sign out',
  ]);

  await app.user.click(within(warning()).getByRole('button', { name: 'Cancel' }));

  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  expect(app.firebase.signedIn).toBe('ada@example.com');
  expect(currentPath()).toBe('/settings');
  expect(await app.notes()).toEqual(['n1']);
});

test('the warning counts every edit not yet sent, and speaks of them as several', async () => {
  const app = await signedIn();
  await app.write('n1');
  await app.write('n2');
  await app.write('n3');

  await app.user.click(signOutButton());

  expect(await screen.findByRole('heading', { name: '3 edits haven’t reached your account' })).toBeInTheDocument();
  expect(warning()).toHaveTextContent('Wait a moment and they’ll be sent first, or sign out and lose them.');
  expect(within(warning()).getByRole('button', { name: 'Send them, then sign out' })).toBeInTheDocument();
});

test('offline, the warning speaks of several unsent edits as several', async () => {
  const app = await signedIn();
  act(() => setOnline(false));
  await app.write('n1');
  await app.write('n2');

  await app.user.click(signOutButton());

  expect(await screen.findByRole('alertdialog')).toHaveTextContent(
    'You’re offline, so they can’t be sent yet. Signing out deletes this browser’s copy of your notes, and these edits with it.',
  );
});

test('sending one edit says it is signed out once that edit is in the account', async () => {
  const app = await signedIn();
  await app.write('n1');
  await app.user.click(signOutButton());

  await app.user.click(await screen.findByRole('button', { name: 'Send it, then sign out' }));

  expect(await screen.findByRole('heading', { name: 'Sending 1 edit…' })).toBeInTheDocument();
  expect(warning()).toHaveTextContent('0 of 1 sent. You’ll be signed out once it’s in your account.');
});

test('“Sign out anyway” deletes the unsent edit and signs out', async () => {
  const app = await signedIn();
  await app.write('n1');
  await app.user.click(signOutButton());

  await app.user.click(await screen.findByRole('button', { name: 'Sign out anyway' }));

  await waitFor(() => expect(currentPath()).toBe('/login'));
  expect(app.firebase.signedIn).toBeNull();
  expect(await app.notes()).toEqual([]);
});

test('“Send them, then sign out” shows how many have been sent, and signs out once all of them reach the server', async () => {
  const app = await signedIn();
  await app.write('n1');
  await app.write('n2');
  await app.user.click(signOutButton());

  await app.user.click(await screen.findByRole('button', { name: 'Send them, then sign out' }));

  expect(await screen.findByRole('heading', { name: 'Sending 2 edits…' })).toBeInTheDocument();
  expect(warning()).toHaveTextContent('0 of 2 sent. You’ll be signed out once they’re all in your account.');

  await app.send('n1');

  await waitFor(() => expect(warning()).toHaveTextContent('1 of 2 sent.'));
  expect(app.firebase.signedIn).toBe('ada@example.com');

  await app.send('n2');

  await waitFor(() => expect(currentPath()).toBe('/login'));
  expect(app.firebase.signedIn).toBeNull();
  expect(await app.notes()).toEqual([]);
});

test('offline, the warning offers to wait for a connection, and signs out once back online and sent', async () => {
  const app = await signedIn();
  act(() => setOnline(false));
  await app.write('n1');
  await app.user.click(signOutButton());

  expect(await screen.findByRole('alertdialog')).toHaveTextContent(
    'You’re offline, so it can’t be sent yet. Signing out deletes this browser’s copy of your notes, and this edit with it.',
  );
  expect(screen.queryByRole('button', { name: /^Send/ })).not.toBeInTheDocument();

  await app.user.click(screen.getByRole('button', { name: 'Wait for a connection' }));

  expect(await screen.findByRole('heading', { name: 'Waiting for a connection…' })).toBeInTheDocument();
  expect(warning()).toHaveTextContent('You’ll be signed out once you’re back online and your 1 edit has been sent.');

  act(() => setOnline(true));
  expect(await screen.findByRole('heading', { name: 'Sending 1 edit…' })).toBeInTheDocument();
  await app.send('n1');

  await waitFor(() => expect(currentPath()).toBe('/login'));
  expect(await app.notes()).toEqual([]);
});

test('“Stay signed in” while waiting gives up: the edit reaching the server afterwards leaves the user signed in', async () => {
  const app = await signedIn();
  await app.write('n1');
  await app.user.click(signOutButton());
  await app.user.click(await screen.findByRole('button', { name: 'Send it, then sign out' }));
  await screen.findByRole('heading', { name: 'Sending 1 edit…' });

  await app.user.click(screen.getByRole('button', { name: 'Stay signed in' }));

  expect(await screen.findByRole('heading', { name: '1 edit hasn’t reached your account' })).toBeInTheDocument();
  await app.send('n1');
  await wait(200);
  expect(app.firebase.signedIn).toBe('ada@example.com');
  expect(currentPath()).toBe('/settings');
  expect(await app.notes()).toEqual(['n1']);
});

test('in a browser that keeps no lasting storage, Sign out signs out, as there is no copy to delete', async () => {
  const app = await signedIn({ lasting: false });

  await app.user.click(signOutButton());

  await waitFor(() => expect(currentPath()).toBe('/login'));
  expect(app.firebase.signedIn).toBeNull();
});

test('an edit made while waiting joins the total, and the count of those sent never goes back', async () => {
  const app = await signedIn();
  await app.write('n1');
  await app.write('n2');
  await app.write('n3');
  await app.user.click(signOutButton());
  await app.user.click(await screen.findByRole('button', { name: 'Send them, then sign out' }));
  await app.send('n1');
  await app.send('n2');
  await waitFor(() => expect(warning()).toHaveTextContent('2 of 3 sent.'));

  await app.write('n4');

  await waitFor(() => expect(warning()).toHaveTextContent('2 of 4 sent.'));
  expect(screen.getByRole('heading', { name: 'Sending 4 edits…' })).toBeInTheDocument();
});

test('an edit sent and another made at the same moment both count while waiting', async () => {
  const app = await signedIn();
  await app.write('n1');
  await app.write('n2');
  await app.write('n3');
  await app.user.click(signOutButton());
  await app.user.click(await screen.findByRole('button', { name: 'Send them, then sign out' }));
  await app.send('n1');
  await waitFor(() => expect(warning()).toHaveTextContent('1 of 3 sent.'));

  // Both land before the screen reads again, so it sees them in one read.
  storePush(app.db, app.userId, [getDocument(app.db, app.userId, 'n2')!], []);
  createNote(app.db, app.userId, 'n4', { ...verbs, title: 'n4' });
  await act(() => app.storage.write('storePush', app.userId, [], []));

  await waitFor(() => expect(warning()).toHaveTextContent('2 of 4 sent.'));
});
