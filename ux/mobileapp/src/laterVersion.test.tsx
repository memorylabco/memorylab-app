import { createDocument, openDatabase } from '@memorylab/storage';
import { sql } from 'drizzle-orm';

import { saveSession } from './auth/session';
import { appDatabaseName } from './storage/appDatabase';
import { openDriver } from './storage/nodeDriver';
import { network, updates, user } from './test/fakes';
import { fireEvent, renderRouter, screen, waitFor } from './test/router';

beforeAll(() => {
  const db = openDatabase(openDriver(appDatabaseName));
  createDocument(db, { id: 'n1', userId: user.id, contentType: 'note', title: 'Quokkas', content: 'Sleep by day' });
  // What a later version's migration leaves behind, as an update from before it finds the database.
  db.run(sql`insert into __drizzle_migrations (hash, created_at) values ('', ${Date.now() + 1000 * 60 * 60 * 24 * 365})`);
});

const heading = 'Memory Lab needs an update';

async function openApp() {
  await saveSession({ user, idToken: 'stored-id-token', refreshToken: 'stored-refresh-token', expiresAt: Date.now() + 60 * 60 * 1000 });
  await renderRouter('./src/app');
  await screen.findByRole('header', { name: heading });
}

test('an app older than its database says it needs updating and the notes are safe, and opens and sends nothing', async () => {
  await openApp();

  expect(screen.getByText(/Your notes are safe on this phone/)).toBeVisible();
  expect(screen.queryByRole('tab')).toBeNull();
  expect(screen.queryByText('Quokkas')).toBeNull();
  expect(network.requests).toEqual([]);
});

test('it finds the update by itself, and opens it when asked', async () => {
  updates.available = true;
  await openApp();

  const open = await screen.findByRole('button', { name: 'Open the update' });
  expect(updates.restarted).toBe(false);
  await fireEvent.press(open);

  await waitFor(() => expect(updates.restarted).toBe(true));
});

test('with no update yet, it says so and looks again when asked', async () => {
  await openApp();
  expect(await screen.findByText(/There isn’t one for this phone yet/)).toBeVisible();

  updates.available = true;
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));

  expect(await screen.findByRole('button', { name: 'Open the update' })).toBeVisible();
});

test('when the update is withdrawn as it is downloaded, it says there is none and looks again when asked', async () => {
  Object.assign(updates, { available: true, withdrawn: true });
  await openApp();
  expect(await screen.findByText(/There isn’t one for this phone yet/)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Open the update' })).toBeNull();

  updates.withdrawn = false;
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));

  expect(await screen.findByRole('button', { name: 'Open the update' })).toBeVisible();
});

test('offline, it asks for a connection and looks again when asked', async () => {
  Object.assign(updates, { available: true, offline: true });
  await openApp();
  expect(await screen.findByText(/Connect to the internet/)).toBeVisible();

  updates.offline = false;
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));

  expect(await screen.findByRole('button', { name: 'Open the update' })).toBeVisible();
});

test('when the update can’t be opened from here, it says to close the app and open it again', async () => {
  Object.assign(updates, { available: true, reloadFails: true });
  await openApp();

  await fireEvent.press(await screen.findByRole('button', { name: 'Open the update' }));

  expect(await screen.findByText(/Close Memory Lab fully, then open it again/)).toBeVisible();
});

test('a build that takes no updates over the air says where to get one', async () => {
  updates.enabled = false;
  await openApp();

  expect(await screen.findByText(/App Store/)).toBeVisible();
});
