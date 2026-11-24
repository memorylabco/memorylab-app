import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';

import { createDocument, getDocument } from './storage/content';
import { openAppDatabase, type Database } from './storage/database';
import { content, syncCheckpoints } from './storage/schema';
import { acceptIdToken, contentServer, network, secureStoreWrites, setOffline, user, type ContentServer } from './test/fakes';
import { signedIn } from './test/signedIn';

let db: Database;
let server: ContentServer;

beforeEach(async () => {
  await signedIn();
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.delete(content).run();
  db.delete(syncCheckpoints).run();
  server = network.server = contentServer();
});

afterEach(() => {
  jest.useRealTimers();
});

function held() {
  let release = () => {};
  network.held = new Promise<void>((resolve) => {
    release = resolve;
  });
  return async () => {
    network.held = undefined;
    release();
  };
}

const deck = (id: string, title: string) => createDocument(db, { id, userId: user.id, contentType: 'deck', title });

async function renameDeck(from: string, to: string) {
  await fireEvent.press(screen.getByRole('button', { name: `Options for ${from}` }));
  await fireEvent.press(screen.getByRole('button', { name: 'Rename deck' }));
  await fireEvent.changeText(screen.getByLabelText('Deck name'), to);
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
}

test('notes saved on the web show on the phone after launch', async () => {
  server.save({ id: 'n1', title: 'Written on the web', content: '' });

  await renderRouter('./src/app', { initialUrl: '/all-notes' });

  expect(await screen.findByText('Written on the web')).toBeVisible();
});

test('the screens show what the phone holds while a sync waits on the network', async () => {
  createDocument(db, { id: 'n-local', userId: user.id, contentType: 'note', title: 'Already here', content: '' });
  server.save({ id: 'n-web', title: 'Still on its way', content: '' });
  const release = held();

  await renderRouter('./src/app', { initialUrl: '/all-notes' });

  expect(await screen.findByText('Already here')).toBeVisible();
  expect(screen.queryByText('Still on its way')).toBeNull();
  await act(release);
  expect(await screen.findByText('Still on its way')).toBeVisible();
});

test('an edit reaches the server once it is saved', async () => {
  deck('d-gen', 'Genetics');
  await renderRouter('./src/app', { initialUrl: '/decks' });
  await waitFor(() => expect(server.get('d-gen')).toMatchObject({ title: 'Genetics' }));

  await renameDeck('Genetics', 'Heredity');

  await waitFor(() => expect(server.get('d-gen')).toMatchObject({ title: 'Heredity' }));
});

test('an edit made offline reaches the server when the phone reconnects', async () => {
  deck('d-gen', 'Genetics');
  setOffline(true);
  await renderRouter('./src/app', { initialUrl: '/decks' });

  await renameDeck('Genetics', 'Heredity');
  await act(async () => {});
  expect(server.get('d-gen')).toBeUndefined();
  await act(async () => setOffline(false));

  await waitFor(() => expect(server.get('d-gen')).toMatchObject({ title: 'Heredity' }));
});

test('another device’s edit shows within a minute while the app stays open', async () => {
  server.save({ id: 'n1', title: 'Before', content: '' });
  await renderRouter('./src/app', { initialUrl: '/all-notes' });
  expect(await screen.findByText('Before')).toBeVisible();

  server.save({ id: 'n1', title: 'After', updatedAt: Date.now() });
  await act(() => jest.advanceTimersByTimeAsync(60_000));

  expect(await screen.findByText('After')).toBeVisible();
});

test('deleting the account while a push is on its way leaves nothing of it on the server', async () => {
  createDocument(db, { id: 'n1', userId: user.id, contentType: 'note', title: 'Unsynced', content: '' });
  let releasePush = () => {};
  network.heldPath = { path: '/sync/push', until: new Promise<void>((resolve) => (releasePush = resolve)) };
  await renderRouter('./src/app', { initialUrl: '/profile' });
  await waitFor(() => expect(network.requests.some((r) => r.url.pathname.endsWith('/sync/push'))).toBe(true));

  await fireEvent.press(screen.getByRole('button', { name: 'Delete account…' }));
  await fireEvent.press(screen.getByRole('checkbox', { name: 'I understand this can’t be undone.' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Delete my account' }));
  await act(async () => releasePush());
  expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeVisible();

  expect(server.get('n1')).toBeUndefined();
});

test('a pull that lands while signing out leaves none of the account’s notes on the phone', async () => {
  server.save({ id: 'n1', title: 'From the web', content: '' });
  const releasePull = held();
  await renderRouter('./src/app', { initialUrl: '/profile' });
  let releaseSignOut = () => {};
  secureStoreWrites.held = new Promise<void>((resolve) => {
    releaseSignOut = resolve;
  });

  await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));
  await act(releasePull);
  await act(async () => releaseSignOut());
  expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeVisible();

  expect(getDocument(db, user.id, 'n1')).toBeUndefined();
});

test('a pull that lands after a failed sign-out still lets every note come back', async () => {
  server.save({ id: 'n1', title: 'First', content: '' });
  await renderRouter('./src/app', { initialUrl: '/profile' });
  await waitFor(() => expect(getDocument(db, user.id, 'n1')).toBeDefined());
  server.save({ id: 'n2', title: 'Second', content: '' });
  let releasePull = () => {};
  network.heldPath = { path: '/sync/pull', until: new Promise<void>((resolve) => (releasePull = resolve)) };
  await act(async () => setOffline(false));
  secureStoreWrites.failDeletes = true;

  await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/couldn't sign you out/);
  network.heldPath = undefined;
  await act(async () => releasePull());
  await act(async () => setOffline(false));

  await waitFor(() => expect(getDocument(db, user.id, 'n1')).toBeDefined());
  expect(getDocument(db, user.id, 'n2')).toBeDefined();
});

test('answering a card in revision reaches the server', async () => {
  const due = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  server.save({ id: 'd-cell', contentType: 'deck', title: 'Cell Biology' });
  server.save({
    id: 'n1',
    title: 'Mitochondria',
    content: 'Two membranes.',
    topicId: 'd-cell',
    reviewData: { easeFactor: 2.5, interval: 1, repetitions: 1, nextReviewDate: due },
  });
  await renderRouter('./src/app', { initialUrl: '/' });
  await waitFor(() => expect(getDocument(db, user.id, 'n1')).toBeDefined());

  await fireEvent.press(screen.getByRole('tab', { name: 'Revise' }));
  await fireEvent.press(await screen.findByRole('button', { name: /^Start/ }));
  const reveal = screen.queryByRole('button', { name: /^(Show answer|Reveal answers|Show note)$/ });
  if (reveal) await fireEvent.press(reveal);
  await fireEvent.press(screen.getByRole('button', { name: /^Easy/ }));

  await waitFor(() => expect(server.get('n1')?.reviewData.nextReviewDate).not.toBe(due));
});
