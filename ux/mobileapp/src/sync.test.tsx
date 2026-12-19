import { act, fireEvent, renderRouter, screen, waitFor } from './test/router';

import { createDocument, getDocument, type Database } from '@memorylab/storage';
import { openAppDatabase } from './storage/appDatabase';
import { content, syncCheckpoints } from '@memorylab/storage/schema';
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

test('a card edited offline in revision reaches the server when the phone reconnects, still due as it was', async () => {
  const due = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  server.save({
    id: 'n1',
    title: 'Mitochondria',
    content: 'Two membranes.',
    flashcard: { front: 'What folds into cristae?', back: 'The inner membrane', hint: '' },
    reviewData: { easeFactor: 2.5, interval: 1, repetitions: 1, nextReviewDate: due },
  });
  await renderRouter('./src/app', { initialUrl: '/' });
  await waitFor(() => expect(getDocument(db, user.id, 'n1')).toBeDefined());
  await act(async () => setOffline(true));

  await fireEvent.press(screen.getByRole('tab', { name: 'Revise' }));
  await fireEvent.press(await screen.findByRole('button', { name: /^Start/ }));
  await fireEvent.press(screen.getByRole('button', { name: 'Edit flashcard' }));
  await fireEvent.changeText(screen.getByLabelText('Back'), 'The inner one');
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await act(async () => {});
  expect(server.get('n1')?.flashcard.back).toBe('The inner membrane');
  await act(async () => setOffline(false));

  await waitFor(() =>
    expect(server.get('n1')).toMatchObject({ flashcard: { back: 'The inner one' }, reviewData: { nextReviewDate: due } }),
  );
});

test('a deck archived on the phone reaches the server archived, and unarchived when unarchived', async () => {
  deck('d-gen', 'Genetics');
  await renderRouter('./src/app', { initialUrl: '/decks' });
  await waitFor(() => expect(server.get('d-gen')).toMatchObject({ title: 'Genetics' }));

  await fireEvent.press(screen.getByRole('button', { name: 'Options for Genetics' }));
  await fireEvent.press(screen.getByRole('button', { name: /^Archive deck/ }));

  await waitFor(() => expect(server.get('d-gen')).toMatchObject({ title: 'Genetics', isArchived: true }));

  await fireEvent.press(screen.getByRole('tab', { name: 'Archived' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Options for Genetics' }));
  await fireEvent.press(screen.getByRole('button', { name: /^Unarchive deck/ }));

  await waitFor(() => expect(server.get('d-gen')).toMatchObject({ title: 'Genetics', isArchived: false }));
});

test('a deck archived on the web during a session drops the cards from it that are left', async () => {
  const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const [oldest, older, old] = [daysAgo(3), daysAgo(2), daysAgo(1)];
  server.save({ id: 'd-cell', contentType: 'deck', title: 'Cell Biology' });
  server.save({ id: 'd-gen', contentType: 'deck', title: 'Genetics' });
  server.save({ id: 'n1', title: 'Mitochondria', content: '', topicId: 'd-cell', reviewData: { nextReviewDate: oldest } });
  server.save({ id: 'n2', title: 'Alleles', content: '', topicId: 'd-gen', reviewData: { nextReviewDate: older } });
  server.save({ id: 'n3', title: 'Dominance', content: '', topicId: 'd-gen', reviewData: { nextReviewDate: old } });
  await renderRouter('./src/app', { initialUrl: '/' });
  await waitFor(() => expect(getDocument(db, user.id, 'n3')).toBeDefined());
  await fireEvent.press(screen.getByRole('tab', { name: 'Revise' }));
  await fireEvent.press(await screen.findByRole('button', { name: /^Start/ }));
  expect(screen.getByText('Card 1 of 3')).toBeVisible();

  server.save({ id: 'd-gen', isArchived: true, updatedAt: Date.now() });
  await act(() => jest.advanceTimersByTimeAsync(60_000));
  await waitFor(() => expect(getDocument(db, user.id, 'd-gen')?.isArchived).toBe(true));

  expect(await screen.findByText('Card 1 of 1')).toBeVisible();
  const reveal = screen.queryByRole('button', { name: /^(Show answer|Reveal answers|Show note)$/ });
  if (reveal) await fireEvent.press(reveal);
  await fireEvent.press(screen.getByRole('button', { name: /^Easy/ }));
  expect(getDocument(db, user.id, 'n2')?.reviewData.nextReviewDate).toBe(older);
  expect(getDocument(db, user.id, 'n3')?.reviewData.nextReviewDate).toBe(old);
});

test('a note taken out of revision on the web during a session drops its card, if it has not come up yet', async () => {
  const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  server.save({ id: 'n1', title: 'Mitochondria', content: '', reviewData: { nextReviewDate: daysAgo(2) } });
  server.save({ id: 'n2', title: 'Alleles', content: '', reviewData: { nextReviewDate: daysAgo(1) } });
  await renderRouter('./src/app', { initialUrl: '/' });
  await waitFor(() => expect(getDocument(db, user.id, 'n2')).toBeDefined());
  await fireEvent.press(screen.getByRole('tab', { name: 'Revise' }));
  await fireEvent.press(await screen.findByRole('button', { name: /^Start/ }));
  expect(screen.getByText('Card 1 of 2')).toBeVisible();

  server.save({ id: 'n2', reviewData: { repetitions: 3 }, updatedAt: Date.now() });
  await act(() => jest.advanceTimersByTimeAsync(60_000));
  await waitFor(() => expect(getDocument(db, user.id, 'n2')?.reviewData).toEqual({ repetitions: 3 }));

  expect(await screen.findByText('Card 1 of 1')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Show note' }));
  await fireEvent.press(screen.getByRole('button', { name: /^Easy/ }));
  expect(screen.getByRole('header', { name: 'Session complete' })).toBeVisible();
  expect(getDocument(db, user.id, 'n2')?.reviewData).toEqual({ repetitions: 3 });
});

test('a card being edited when the web takes its note out of revision stays open until Done, and then leaves', async () => {
  const due = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  server.save({ id: 'n1', title: 'Mitochondria', content: '', flashcard: { front: 'What folds?', back: 'The inner membrane' }, reviewData: { nextReviewDate: due } });
  await renderRouter('./src/app', { initialUrl: '/' });
  await waitFor(() => expect(getDocument(db, user.id, 'n1')).toBeDefined());
  await fireEvent.press(screen.getByRole('tab', { name: 'Revise' }));
  await fireEvent.press(await screen.findByRole('button', { name: /^Start/ }));
  await fireEvent.press(screen.getByRole('button', { name: 'Edit flashcard' }));
  await fireEvent.changeText(screen.getByLabelText('Front'), 'What folds into cristae?');

  server.save({ id: 'n1', reviewData: { repetitions: 3 }, updatedAt: Date.now() });
  await act(() => jest.advanceTimersByTimeAsync(60_000));
  await waitFor(() => expect(getDocument(db, user.id, 'n1')?.reviewData).toEqual({ repetitions: 3 }));

  expect(screen.getByLabelText('Front')).toHaveDisplayValue('What folds into cristae?');
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  expect(getDocument(db, user.id, 'n1')?.flashcard.front).toBe('What folds into cristae?');
  expect(screen.getByRole('header', { name: 'Session complete' })).toBeVisible();
});

test('a deck archived on the web moves to Archived on the phone, and its notes stop coming up', async () => {
  const due = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  server.save({ id: 'd-gen', contentType: 'deck', title: 'Genetics', isArchived: true });
  server.save({ id: 'n1', title: 'Alleles', content: '', topicId: 'd-gen', reviewData: { nextReviewDate: due } });
  await renderRouter('./src/app', { initialUrl: '/decks' });
  await waitFor(() => expect(getDocument(db, user.id, 'n1')).toBeDefined());

  expect(screen.queryByText('Genetics')).toBeNull();
  await fireEvent.press(screen.getByRole('tab', { name: 'Archived' }));
  expect(screen.getByText('Genetics')).toBeVisible();
  await fireEvent.press(screen.getByRole('tab', { name: 'Revise' }));
  expect(screen.getByRole('header', { name: 'All caught up' })).toBeVisible();
});
