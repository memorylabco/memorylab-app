import { createDocument, documentsToPush, type Database } from '@memorylab/storage';
import { content, syncCheckpoints } from '@memorylab/storage/schema';

import { openAppDatabase } from './storage/appDatabase';
import { acceptIdToken, contentServer, network, setOffline, user, type ContentServer } from './test/fakes';
import { act, fireEvent, renderRouter, screen } from './test/router';
import { signedIn } from './test/signedIn';

const second = 1000;
const minute = 60 * second;

let db: Database;
let server: ContentServer;

beforeEach(async () => {
  jest.useFakeTimers({ now: new Date(2026, 2, 3, 9) });
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.delete(content).run();
  db.delete(syncCheckpoints).run();
  await signedIn();
  server = network.server = contentServer();
});

afterEach(() => {
  jest.useRealTimers();
});

const note = (id: string) => createDocument(db, { id, userId: user.id, contentType: 'note', title: id, content: '' });
const wait = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const signedOut = () => screen.queryByRole('button', { name: 'Continue with Google' }) !== null;

async function askToSignOut() {
  await renderRouter('./src/app', { initialUrl: '/profile' });
  await wait(second);
  await press('Sign out');
}

test('changes can be sent before signing out, with how many are left, and the phone signs out once all are', async () => {
  network.contentApiDown = true;
  note('n1');
  note('n2');
  await askToSignOut();
  expect(screen.getByRole('alert')).toHaveTextContent('2 changes on this phone haven’t been uploaded yet. Signing out deletes them.');

  await press('Send them, then sign out');
  await wait(second);
  expect(screen.getByText('Sending 2 changes…')).toBeVisible();
  expect(screen.getByText('You’ll be signed out once they’ve been sent.')).toBeVisible();
  expect(signedOut()).toBe(false);

  network.contentApiDown = false;
  await wait(minute);

  expect(signedOut()).toBe(true);
  expect(server.get('n1')).toMatchObject({ title: 'n1' });
  expect(server.get('n2')).toMatchObject({ title: 'n2' });
});

test('sending starts at once, and counts down as changes are sent', async () => {
  network.contentApiDown = true;
  // A push takes 50 at a time.
  for (let n = 0; n < 60; n++) note(`n${n}`);
  await askToSignOut();
  network.contentApiDown = false;
  let releases: (() => void)[] = [];
  const push = server.push.bind(server);
  let held: Promise<void> | undefined;
  server.push = (body) => {
    const reply = push(body);
    // The next request waits, once this one is answered.
    held = new Promise((resolve) => releases.push(resolve));
    network.heldPath = { path: '/sync/push', until: held };
    return reply;
  };

  await press('Send them, then sign out');
  await wait(second);

  expect(screen.getByText('Sending 10 changes…')).toBeVisible();
  network.heldPath = undefined;
  await act(async () => releases.forEach((release) => release()));
  await wait(second);
  expect(signedOut()).toBe(true);
});

test('offline, it waits for a connection, then sends the change and signs out', async () => {
  setOffline(true);
  note('n1');
  await askToSignOut();
  expect(screen.getByRole('alert')).toHaveTextContent(
    '1 change on this phone hasn’t been uploaded yet, and can’t be while you’re offline. Signing out deletes it.',
  );

  await press('Wait for a connection');
  expect(screen.getByText('Waiting for a connection…')).toBeVisible();
  expect(screen.getByText('You’ll be signed out once you’re back online and 1 change has been sent.')).toBeVisible();
  await wait(5 * minute);
  expect(signedOut()).toBe(false);

  await act(async () => setOffline(false));
  await wait(second);

  expect(signedOut()).toBe(true);
  expect(server.get('n1')).toBeDefined();
});

test('waiting can be stopped, and what is then sent signs nobody out', async () => {
  setOffline(true);
  note('n1');
  await askToSignOut();
  await press('Wait for a connection');

  await press('Stay signed in');
  await act(async () => setOffline(false));
  await wait(minute);

  expect(documentsToPush(db, user.id)).toEqual([]);
  expect(signedOut()).toBe(false);
  expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible();
});

test('leaving Profile stops waiting, so nobody is signed out as they write', async () => {
  setOffline(true);
  note('n1');
  await askToSignOut();
  await press('Wait for a connection');

  await fireEvent.press(screen.getByRole('tab', { name: 'Home' }));
  await act(async () => setOffline(false));
  await wait(minute);

  expect(server.get('n1')).toBeDefined();
  expect(signedOut()).toBe(false);
  await fireEvent.press(screen.getByRole('tab', { name: 'Profile' }));
  expect(screen.queryByText(/Waiting for a connection|Sending/)).toBeNull();
});

test('while sending keeps failing it says so, and still offers to stay', async () => {
  network.contentApiDown = true;
  note('n1');
  await askToSignOut();
  await press('Send it, then sign out');
  await wait(2 * minute);

  expect(screen.getByText('Memory Lab can’t send it right now, and keeps trying. You’ll be signed out once it’s been sent.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Stay signed in' })).toBeEnabled();
  expect(signedOut()).toBe(false);
});
