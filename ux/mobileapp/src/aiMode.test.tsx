import { act, fireEvent, renderRouter, screen, waitFor, within } from './test/router';

import { getDocument, type Database } from '@memorylab/storage';
import { content, syncCheckpoints } from '@memorylab/storage/schema';
import { openAppDatabase } from './storage/appDatabase';
import { acceptIdToken, contentServer, network, setOffline, user, type ContentServer } from './test/fakes';
import { signedIn } from './test/signedIn';

const settingsId = `settings-${user.id}`;
const label = 'AI for new notes';

let db: Database;
let server: ContentServer;

beforeEach(async () => {
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.delete(content).run();
  db.delete(syncCheckpoints).run();
  await signedIn();
  server = network.server = contentServer();
});

const row = () => screen.getByRole('button', { name: new RegExp(`^${label}`) });

async function openProfile() {
  await renderRouter('./src/app', { initialUrl: '/profile' });
  await screen.findByRole('header', { name: 'Profile' });
}

async function openChoice() {
  await fireEvent.press(row());
  expect(await screen.findByRole('header', { name: label })).toBeVisible();
}

test('an account the server already holds notes of shows Copilot', async () => {
  server.save({ id: 'n1', title: 'From v1' });

  await openProfile();

  await waitFor(() => expect(getDocument(db, user.id, 'n1')).toBeDefined());
  expect(within(row()).getByText('Copilot')).toBeVisible();
  expect(server.get(settingsId)).toBeUndefined();
});

test('a new account is saved as Autopilot once the phone first syncs', async () => {
  await openProfile();

  await waitFor(() => expect(within(row()).getByText('Autopilot')).toBeVisible());
  await waitFor(() => expect(server.get(settingsId)).toMatchObject({ aiMode: 'autopilot' }));
});

test('the choice says what each mode does, and saves the one picked without changing any note', async () => {
  server.save({ id: 'n1', title: 'Filed by hand', deckId: 'd1', tags: ['biology'] });
  await openProfile();
  await waitFor(() => expect(getDocument(db, user.id, 'n1')).toBeDefined());
  const note = getDocument(db, user.id, 'n1');
  await openChoice();

  expect(screen.getByRole('radio', { name: 'Copilot' })).toBeChecked();
  expect(screen.getByText('AI files your new notes in a deck and tags them for you.')).toBeVisible();
  expect(screen.getByText('AI suggests a deck and tags for your new notes, and asks before adding them.')).toBeVisible();
  // A screen reader reads a radio's label, and hint, but not the text inside it.
  expect(screen.getByHintText('AI files your new notes in a deck and tags them for you.')).toBe(
    screen.getByRole('radio', { name: 'Autopilot' }),
  );
  expect(screen.getByHintText('AI suggests a deck and tags for your new notes, and asks before adding them.')).toBe(
    screen.getByRole('radio', { name: 'Copilot' }),
  );
  await fireEvent.press(screen.getByRole('radio', { name: 'Autopilot' }));

  expect(screen.getByRole('radio', { name: 'Autopilot' })).toBeChecked();
  await waitFor(() => expect(server.get(settingsId)).toMatchObject({ aiMode: 'autopilot' }));
  expect(getDocument(db, user.id, 'n1')).toEqual(note);
  await fireEvent.press(screen.getByRole('button', { name: 'Back to profile' }));
  expect(within(row()).getByText('Autopilot')).toBeVisible();
});

test('a mode chosen on the web shows once the phone syncs', async () => {
  server.save({ id: settingsId, contentType: 'settings', aiMode: 'copilot', useAi: true });
  await openProfile();
  await waitFor(() => expect(within(row()).getByText('Copilot')).toBeVisible());

  server.save({ id: settingsId, aiMode: 'autopilot', updatedAt: Date.now() });
  // A reconnect makes the phone sync.
  await act(async () => setOffline(false));

  await waitFor(() => expect(within(row()).getByText('Autopilot')).toBeVisible());
});
