import { Linking } from 'react-native';

import { act, fireEvent, renderHook, renderRouter, screen, waitFor } from './test/router';

import { useAccount } from './account/useAccount';
import { AuthProvider, useAuth } from './auth/AuthProvider';

import { saveSession } from './auth/session';
import { createDocument, deleteDocument, documentsToPush, getDocument } from '@memorylab/storage';
import { appDatabaseName, openAppDatabase } from './storage/appDatabase';
import { databaseFiles } from './storage/nodeDriver';
import { content } from '@memorylab/storage/schema';
import { acceptIdToken, network, secureStoreHolds, secureStoreWrites, user } from './test/fakes';
import { syncedBefore } from './test/signedIn';

const deleteRequests = () => network.requests.filter((r) => r.url.pathname.endsWith('/account/delete'));

async function signedIn({ serverAccepts = true } = {}) {
  if (serverAccepts) acceptIdToken('firebase-id-1');
  await syncedBefore();
  await saveSession({ user, idToken: 'firebase-id-1', refreshToken: 'firebase-refresh-1', expiresAt: Date.now() + 60 * 60 * 1000 });
}

async function syncedNote(id: string, userId = user.id) {
  const db = await openAppDatabase();
  createDocument(db, { id, userId, contentType: 'note', title: id });
  db.update(content).set({ pendingPush: false }).run();
}

async function unsyncedNote(id: string) {
  const db = await openAppDatabase();
  createDocument(db, { id, userId: user.id, contentType: 'note', title: id });
}

async function stored(id: string, userId = user.id) {
  return getDocument(await openAppDatabase(), userId, id);
}

async function signedOut() {
  expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeVisible();
  expect(secureStoreHolds('firebase-id-1')).toBe(false);
  expect(secureStoreHolds('firebase-refresh-1')).toBe(false);
}

async function openDeleteAccount() {
  await renderRouter('./src/app', { initialUrl: '/profile' });
  await fireEvent.press(screen.getByRole('button', { name: 'Delete account…' }));
  expect(await screen.findByRole('header', { name: 'Delete your account?' })).toBeVisible();
}

async function confirmDelete() {
  await fireEvent.press(screen.getByRole('checkbox', { name: 'I understand this can’t be undone.' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Delete my account' }));
}

beforeEach(async () => {
  (await openAppDatabase()).delete(content).run();
});

test('Profile shows who is signed in', async () => {
  await signedIn();

  await renderRouter('./src/app', { initialUrl: '/profile' });

  expect(screen.getByText('Ada')).toBeVisible();
  expect(screen.getByText('ada@example.com')).toBeVisible();
});

test('Profile opens how to use Memory Lab in Claude and ChatGPT, saying it opens the browser', async () => {
  const visited: string[] = [];
  jest.spyOn(Linking, 'openURL').mockImplementation(async (url) => void visited.push(url));
  await signedIn();
  await renderRouter('./src/app', { initialUrl: '/profile' });
  const row = screen.getByRole('link', { name: 'Claude and ChatGPT, save and find notes from a chat' });
  expect(row).toHaveProp('accessibilityHint', 'Opens in your browser');

  await fireEvent.press(row);

  expect(visited).toEqual(['https://www.memorylab.co/connectors']);
});

test('signing out with nothing unsynced returns to sign-in and removes the tokens and this account’s notes', async () => {
  await signedIn();
  await syncedNote('n1');
  await syncedNote('other-n1', 'uid-2');
  await renderRouter('./src/app', { initialUrl: '/profile' });

  await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));

  await signedOut();
  expect(await stored('n1')).toBeUndefined();
  expect(await stored('other-n1', 'uid-2')).toBeDefined();
});

test('signing out leaves none of the account’s text in the phone’s files, a deleted note’s included', async () => {
  await signedIn();
  const db = await openAppDatabase();
  const text = (words: string) => `${words}. `.repeat(1500);
  createDocument(db, { id: 'gone', userId: user.id, contentType: 'note', title: 'Gone', content: text('Deleted long before') });
  deleteDocument(db, user.id, 'gone');
  createDocument(db, { id: 'n1', userId: user.id, contentType: 'note', title: 'Kept', content: text('Quokkas sleep by day') });
  await syncedNote('other-n2', 'uid-2');
  const left = () => {
    const files = databaseFiles(appDatabaseName).toLowerCase();
    return ['deleted long before', 'quokkas sleep by day'].filter((words) => files.includes(words));
  };
  expect(left()).toContain('quokkas sleep by day');
  await renderRouter('./src/app', { initialUrl: '/profile' });

  await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));

  await signedOut();
  expect(left()).toEqual([]);
  expect(await stored('other-n2', 'uid-2')).toBeDefined();
});

test('a sign-out the phone cannot finish says so and can be tried again', async () => {
  await signedIn();
  await renderRouter('./src/app', { initialUrl: '/profile' });
  secureStoreWrites.failDeletes = true;

  await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(/couldn't sign you out/);
  secureStoreWrites.failDeletes = false;
  await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));

  await signedOut();
});

test('signing out with unsynced changes warns first, and staying keeps them', async () => {
  await signedIn();
  await unsyncedNote('n1');
  await renderRouter('./src/app', { initialUrl: '/profile' });

  await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(/1 change on this phone hasn’t been uploaded/);
  await fireEvent.press(screen.getByRole('button', { name: 'Stay signed in' }));

  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByRole('header', { name: 'Profile' })).toBeVisible();
  expect(await stored('n1')).toBeDefined();
  expect(secureStoreHolds('firebase-refresh-1')).toBe(true);
});

test('signing out anyway after the warning deletes the unsynced changes', async () => {
  await signedIn();
  await unsyncedNote('n1');
  await unsyncedNote('n2');
  await renderRouter('./src/app', { initialUrl: '/profile' });

  await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/2 changes on this phone haven’t been uploaded/);
  await fireEvent.press(screen.getByRole('button', { name: 'Sign out anyway' }));

  await signedOut();
  expect(documentsToPush(await openAppDatabase(), user.id)).toEqual([]);
});

test('deleting the account needs the box ticked first', async () => {
  await signedIn();
  await openDeleteAccount();

  expect(screen.getByRole('button', { name: 'Delete my account' })).toBeDisabled();
  await fireEvent.press(screen.getByRole('button', { name: 'Delete my account' }));

  expect(deleteRequests()).toEqual([]);
});

test('keeping the account sends nothing and returns to Profile', async () => {
  await signedIn();
  await openDeleteAccount();

  await fireEvent.press(screen.getByRole('checkbox', { name: 'I understand this can’t be undone.' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Keep my account' }));

  expect(screen).toHavePathname('/profile');
  expect(deleteRequests()).toEqual([]);
});

test('a deleted account signs the phone out and removes everything on it, unsynced changes too', async () => {
  await signedIn();
  await syncedNote('n1');
  await unsyncedNote('n2');
  await openDeleteAccount();

  await confirmDelete();

  await signedOut();
  expect(deleteRequests()).toEqual([expect.objectContaining({ method: 'POST', headers: expect.objectContaining({ 'x-user-auth': 'firebase-id-1' }) })]);
  expect(await stored('n1')).toBeUndefined();
  expect(documentsToPush(await openAppDatabase(), user.id)).toEqual([]);
});

test.each([
  ['the API fails', () => (network.accountDeleteFails = true)],
  ['there is no network', () => (network.offline = true)],
])('when %s, deleting the account keeps the phone signed in with its notes and can be retried', async (_, fail) => {
  await signedIn();
  await unsyncedNote('n1');
  await openDeleteAccount();
  fail();

  await confirmDelete();

  expect(await screen.findByRole('alert')).toHaveTextContent(/couldn't delete your account/);
  expect(screen.getByRole('header', { name: 'Delete your account?' })).toBeVisible();
  expect(await stored('n1')).toBeDefined();
  expect(secureStoreHolds('firebase-refresh-1')).toBe(true);

  network.accountDeleteFails = false;
  network.offline = false;
  await fireEvent.press(screen.getByRole('button', { name: 'Delete my account' }));

  await signedOut();
  expect(await stored('n1')).toBeUndefined();
});

test('a token the API rejects mid-way is refreshed and the delete sent once more', async () => {
  await signedIn({ serverAccepts: false });
  await openDeleteAccount();

  await confirmDelete();

  await signedOut();
  expect(deleteRequests().map((r) => r.headers['x-user-auth'])).toEqual(['firebase-id-1', 'firebase-id-2']);
});

test('while the delete is in flight the screen cannot be left', async () => {
  await signedIn();
  await openDeleteAccount();
  let release = () => {};
  network.held = new Promise((resolve) => {
    release = resolve;
  });
  await fireEvent.press(screen.getByRole('checkbox', { name: 'I understand this can’t be undone.' }));

  await fireEvent.press(screen.getByRole('button', { name: 'Delete my account' }));

  expect(screen.getByRole('button', { name: 'Back to profile' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Keep my account' })).toBeDisabled();
  network.held = undefined;
  await act(async () => release());
  await signedOut();
});

test('a delete still rejected after a refresh keeps the phone signed in', async () => {
  await signedIn();
  await unsyncedNote('n1');
  await openDeleteAccount();
  network.accountDeleteRejects = true;

  await confirmDelete();

  await waitFor(() => expect(deleteRequests()).toHaveLength(2));
  expect(await screen.findByRole('alert')).toHaveTextContent(/couldn't delete your account/);
  expect(await stored('n1')).toBeDefined();
});

test('a delete that succeeds after the user switched account leaves the new account signed in', async () => {
  const previous = { ...user, id: 'uid-previous' };
  acceptIdToken('previous-id');
  await saveSession({ user: previous, idToken: 'previous-id', refreshToken: 'previous-refresh', expiresAt: Date.now() + 60 * 60 * 1000 });
  const { result } = await renderHook(() => ({ account: useAccount(), auth: useAuth() }), { wrapper: AuthProvider });
  await waitFor(() => expect(result.current.auth.status).toBe('signedIn'));
  let release = () => {};
  network.held = new Promise((resolve) => {
    release = resolve;
  });
  const deleting = result.current.account.deleteAccount();

  await act(() => result.current.auth.signOut());
  network.held = undefined;
  await act(() => result.current.auth.signInWithGoogle());
  await act(async () => {
    release();
    await deleting;
  });

  expect(result.current.auth.status).toBe('signedIn');
  expect(result.current.auth.user?.id).toBe(user.id);
  expect(secureStoreHolds('firebase-refresh-1')).toBe(true);
});
