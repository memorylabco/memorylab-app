import { act, fireEvent, renderRouter, screen, waitFor } from './test/router';

import { createDocument, getDocument, type Database } from '@memorylab/storage';
import { content, syncCheckpoints } from '@memorylab/storage/schema';
import { saveSession } from './auth/session';
import { openAppDatabase } from './storage/appDatabase';
import { forgetFirstSync } from './sync/firstSync';
import { acceptIdToken, network, secureStoreHolds, secureStoreWrites, setOffline, user, type ContentServer } from './test/fakes';
import { markReminderOffered } from './reminders/reminderOffered';
import { onboardedServer, signedIn } from './test/signedIn';

const gettingYourNotes = () => screen.queryByRole('header', { name: 'Getting your notes' });
const home = () => screen.findByRole('header', { name: 'Memory Lab' });
const onceOnEachPhone = 'This happens once on each phone. Memory Lab opens once everything has arrived.';
const backOnline = 'The rest download when you’re back online. Memory Lab opens once everything has arrived.';

let db: Database;
let server: ContentServer;

// A phone signed in to the account that hasn't finished a first sync of it, such as one closed during it.
async function signedInUnsynced() {
  await saveSession({ user, idToken: 'stored-id-token', refreshToken: 'firebase-refresh-1', expiresAt: Date.now() + 60 * 60 * 1000 });
}

function hold(path?: string) {
  let release = () => {};
  const until = new Promise<void>((resolve) => {
    release = resolve;
  });
  if (path) network.heldPath = { path, until };
  else network.held = until;
  return () =>
    act(async () => {
      network.held = undefined;
      network.heldPath = undefined;
      release();
    });
}

const note = (id: string) => createDocument(db, { id, userId: user.id, contentType: 'note', title: id, content: '' });

function received(count: number) {
  db.transaction(() => {
    for (let i = 0; i < count; i++) note(`n${i}`);
  });
  db.update(content).set({ pendingPush: false }).run();
}

beforeEach(async () => {
  db = await openAppDatabase();
  db.delete(content).run();
  db.delete(syncCheckpoints).run();
  forgetFirstSync(db, user.id);
  acceptIdToken('stored-id-token');
  await markReminderOffered();
  server = network.server = onboardedServer();
});

test('signing in shows "Getting your notes" in place of the tabs until the first sync has caught up, then Home', async () => {
  server.save({ id: 'n-web', title: 'Written on the web', content: '' });
  const release = hold('/sync/pull');
  await renderRouter('./src/app');

  await fireEvent.press(await screen.findByRole('button', { name: 'Continue with Google' }));

  await waitFor(() => expect(gettingYourNotes()).toBeVisible());
  expect(screen.getByText(onceOnEachPhone)).toBeVisible();
  expect(screen.queryByRole('tab', { name: 'Home' })).toBeNull();
  await release();
  expect(await home()).toBeVisible();
  expect(gettingYourNotes()).toBeNull();
  expect(getDocument(db, user.id, 'n-web')).toBeDefined();
});

test.each(['/', '/decks', '/profile', '/all-notes'])('opening %s before the first sync has finished shows "Getting your notes"', async (url) => {
  await signedInUnsynced();
  hold();

  await renderRouter('./src/app', { initialUrl: url });

  await waitFor(() => expect(gettingYourNotes()).toBeVisible());
  expect(screen.queryByRole('tab', { name: 'Home' })).toBeNull();
});

test.each([
  [1, '1 item so far'],
  [1284, '1,284 items so far'],
])('the first sync screen counts the %s items the phone holds so far', async (count, label) => {
  await signedInUnsynced();
  received(count);
  hold();

  await renderRouter('./src/app');

  expect(await screen.findByLabelText(label)).toBeVisible();
});

test('the first sync screen says who is signed in', async () => {
  await signedInUnsynced();
  hold();

  await renderRouter('./src/app');

  expect(await screen.findByText(`Signed in as ${user.email}.`)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible();
});

test('"Sign out" on the first sync screen signs out and removes what the phone received', async () => {
  await signedInUnsynced();
  received(2);
  hold();
  await renderRouter('./src/app');

  await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }));

  expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeVisible();
  expect(secureStoreHolds('firebase-refresh-1')).toBe(false);
  expect(getDocument(db, user.id, 'n0')).toBeUndefined();
});

test('"Sign out" on the first sync screen with a change not uploaded warns first, as Profile does', async () => {
  await signedInUnsynced();
  note('unsent');
  hold();
  await renderRouter('./src/app');

  await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(/1 change on this phone hasn’t been uploaded yet. Signing out deletes it./);
  await fireEvent.press(screen.getByRole('button', { name: 'Stay signed in' }));
  expect(gettingYourNotes()).toBeVisible();
  expect(getDocument(db, user.id, 'unsent')).toBeDefined();

  await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Sign out anyway' }));
  expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeVisible();
  expect(getDocument(db, user.id, 'unsent')).toBeUndefined();
});

test('a change sent as the first sync finishes signs out as promised, rather than opening Home', async () => {
  await signedInUnsynced();
  setOffline(true);
  note('unsent');
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Wait for a connection' }));

  await act(async () => setOffline(false));

  expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeVisible();
  expect(server.get('unsent')).toMatchObject({ title: 'unsent' });
  expect(secureStoreHolds('firebase-refresh-1')).toBe(false);
  expect(getDocument(db, user.id, 'unsent')).toBeUndefined();
});

test('offline, the first sync screen waits for a connection, and opens Home once back online and caught up', async () => {
  await signedInUnsynced();
  setOffline(true);

  await renderRouter('./src/app');

  expect(await screen.findByRole('header', { name: 'Waiting for a connection' })).toBeVisible();
  expect(screen.getByText(backOnline)).toBeVisible();
  expect(gettingYourNotes()).toBeNull();
  await act(async () => setOffline(false));
  expect(await home()).toBeVisible();
});

test('a first sync the server fails keeps the first sync screen', async () => {
  await signedInUnsynced();
  network.server = undefined;

  await renderRouter('./src/app');

  await waitFor(() => expect(network.requests.some((r) => r.url.pathname.endsWith('/sync/pull'))).toBe(true));
  expect(gettingYourNotes()).toBeVisible();
  expect(screen.queryByRole('tab', { name: 'Home' })).toBeNull();
});

test('once a sync has caught up, the next launch opens Home before it syncs again', async () => {
  await signedInUnsynced();
  await renderRouter('./src/app');
  expect(await home()).toBeVisible();
  await screen.unmount();
  hold();

  await renderRouter('./src/app');

  expect(await home()).toBeVisible();
  expect(gettingYourNotes()).toBeNull();
});

test('signing out and back in shows "Getting your notes" again', async () => {
  await signedIn();
  await renderRouter('./src/app', { initialUrl: '/profile' });
  await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }));
  const release = hold('/sync/pull');

  await fireEvent.press(await screen.findByRole('button', { name: 'Continue with Google' }));

  await waitFor(() => expect(gettingYourNotes()).toBeVisible());
  await release();
  expect(await home()).toBeVisible();
});

test('signing out from Profile goes to sign-in without showing "Getting your notes"', async () => {
  await signedIn();
  await renderRouter('./src/app', { initialUrl: '/profile' });
  const release = hold();
  let allowSignOut = () => {};
  secureStoreWrites.held = new Promise<void>((resolve) => {
    allowSignOut = resolve;
  });

  await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }));

  expect(screen.getByRole('header', { name: 'Profile' })).toBeVisible();
  expect(gettingYourNotes()).toBeNull();
  await act(async () => {
    secureStoreWrites.held = undefined;
    allowSignOut();
  });
  expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeVisible();
  await release();
});
