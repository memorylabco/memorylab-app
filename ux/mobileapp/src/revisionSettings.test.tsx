import { and, eq } from 'drizzle-orm';
import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';

import { createDocument, getDocument, type Database } from '@memorylab/storage';
import { openAppDatabase } from './storage/appDatabase';
import { content, syncCheckpoints } from '@memorylab/storage/schema';
import { acceptIdToken, contentServer, network, setOffline, user, type ContentServer } from './test/fakes';
import { signedIn } from './test/signedIn';

const day = 24 * 60 * 60 * 1000;
const settingsId = `settings-${user.id}`;

// The fields the web's Settings page keeps in the settings document.
const webSettings = {
  timezone: 'Pacific/Auckland',
  reminderTime: '07:30',
  reminderUtcTime: '18:30',
  reminderEnabled: true,
  defaultNoteMode: 'flashcard',
  betaFeaturesEnabled: true,
};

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

function dueNote(id: string, interval = 4) {
  return createDocument(db, {
    id,
    userId: user.id,
    contentType: 'note',
    title: id,
    content: '',
    reviewData: { easeFactor: 2.5, interval, repetitions: 3, nextReviewDate: new Date(Date.now() - day).toISOString() },
  });
}

const row = (setting: string) => screen.getByRole('button', { name: new RegExp(`^${setting}`) });

const settingsOnPhone = () =>
  db
    .select({ id: content.id })
    .from(content)
    .where(and(eq(content.userId, user.id), eq(content.contentType, 'settings')))
    .all()
    .map((doc) => doc.id);

async function openProfile() {
  await renderRouter('./src/app', { initialUrl: '/profile' });
  await screen.findByRole('header', { name: 'Profile' });
}

async function openPicker(setting: 'Notes per session' | 'Hard interval') {
  await fireEvent.press(row(setting));
  expect(await screen.findByRole('header', { name: setting })).toBeVisible();
}

async function choose(setting: 'Notes per session' | 'Hard interval', option: string) {
  await openPicker(setting);
  const pickedAt = Date.now();
  await fireEvent.press(screen.getByRole('radio', { name: option }));
  expect(screen.getByRole('radio', { name: option })).toBeChecked();
  await fireEvent.press(screen.getByRole('button', { name: 'Back to profile' }));
  await screen.findByRole('header', { name: 'Profile' });
  return pickedAt;
}

async function openRevise() {
  await fireEvent.press(screen.getByRole('tab', { name: 'Revise' }));
}

test('Profile shows ten notes per session and a Hard interval of × 1.0 when nothing is saved', async () => {
  await openProfile();

  expect(within(row('Notes per session')).getByText('10')).toBeVisible();
  expect(within(row('Hard interval')).getByText('× 1.0')).toBeVisible();
});

test('Profile shows the values saved on the web, even ones the phone does not offer', async () => {
  server.save({ id: 'settings-web', contentType: 'settings', revisionNotesCount: 12, hardIntervalMultiplier: 0.75 });

  await openProfile();

  await waitFor(() => expect(within(row('Notes per session')).getByText('12')).toBeVisible());
  expect(within(row('Hard interval')).getByText('× 0.75')).toBeVisible();
});

test('notes per session offers 5 to 30, and the next session holds the number picked', async () => {
  for (let i = 0; i < 25; i++) dueNote(`n${String(i).padStart(2, '0')}`);
  await openProfile();
  await openPicker('Notes per session');

  expect(screen.getAllByRole('radio').map((radio) => radio.props.accessibilityLabel)).toEqual([
    '5 notes',
    '10 notes',
    '15 notes',
    '20 notes',
    '25 notes',
    '30 notes',
  ]);
  expect(screen.getByRole('radio', { name: '10 notes' })).toBeChecked();
  await fireEvent.press(screen.getByRole('button', { name: 'Back to profile' }));
  await choose('Notes per session', '20 notes');

  expect(within(row('Notes per session')).getByText('20')).toBeVisible();
  await openRevise();
  expect(screen.getByText('Sessions hold up to 20 notes.')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: /^Start · 20 notes/ }));
  expect(screen.getByText('Card 1 of 20')).toBeVisible();
});

test('the Hard interval offers × 0.5 to × 1.0, and the next Hard answer uses the one picked', async () => {
  dueNote('n1', 10);
  await openProfile();
  await openPicker('Hard interval');

  expect(screen.getAllByRole('radio').map((radio) => radio.props.accessibilityLabel)).toEqual([
    '× 0.5',
    '× 0.6',
    '× 0.7',
    '× 0.8',
    '× 0.9',
    '× 1.0',
  ]);
  expect(screen.getByRole('radio', { name: '× 1.0' })).toBeChecked();
  await fireEvent.press(screen.getByRole('button', { name: 'Back to profile' }));
  await choose('Hard interval', '× 0.6');

  expect(within(row('Hard interval')).getByText('× 0.6')).toBeVisible();
  await openRevise();
  await fireEvent.press(screen.getByRole('button', { name: /^Start/ }));
  await fireEvent.press(screen.getByRole('button', { name: 'Show note' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Hard, again in 6 days' }));
  expect(getDocument(db, user.id, 'n1')?.reviewData.interval).toBe(6);
});

test.each([
  ['× 0.5', 0.5],
  ['× 0.6', 0.6],
  ['× 0.7', 0.7],
  ['× 0.8', 0.8],
  ['× 0.9', 0.9],
  ['× 1.0', 1],
])('picking %s uploads %s, the value the web’s Settings page offers', async (option, value) => {
  await openProfile();

  await choose('Hard interval', option);

  expect(within(row('Hard interval')).getByText(option)).toBeVisible();
  await waitFor(() => expect(server.get(settingsId)?.hardIntervalMultiplier).toBe(value));
});

test('a change on the phone updates the web’s settings document and keeps every setting it did not change', async () => {
  server.save({ id: 'settings-web', contentType: 'settings', ...webSettings, revisionNotesCount: 10, hardIntervalMultiplier: 0.8 });
  await openProfile();
  await waitFor(() => expect(within(row('Notes per session')).getByText('10')).toBeVisible());
  await waitFor(() => expect(getDocument(db, user.id, 'settings-web')?.serverEtag).toBeDefined());

  const pickedAt = await choose('Notes per session', '25 notes');

  await waitFor(() => expect(server.get('settings-web')?.revisionNotesCount).toBe(25));
  expect(server.get('settings-web')).toEqual({
    id: 'settings-web',
    userId: user.id,
    contentType: 'settings',
    ...webSettings,
    revisionNotesCount: 25,
    hardIntervalMultiplier: 0.8,
    createdAt: 1000,
    updatedAt: pickedAt,
    _deleted: false,
    serverEtag: expect.any(String),
  });
  expect(getDocument(db, user.id, 'settings-web')?.createdAt).toBe(1000);
  expect(server.get(settingsId)).toBeUndefined();
  expect(settingsOnPhone()).toEqual(['settings-web']);
});

test('the first choice creates the settings document the web reads, and the next choice changes that one', async () => {
  await openProfile();

  const createdAt = await choose('Notes per session', '15 notes');
  await waitFor(() => expect(server.get(settingsId)?.revisionNotesCount).toBe(15));
  expect(server.get(settingsId)).toEqual({
    id: settingsId,
    userId: user.id,
    contentType: 'settings',
    revisionNotesCount: 15,
    createdAt,
    updatedAt: createdAt,
    _deleted: false,
    serverEtag: expect.any(String),
  });

  jest.setSystemTime(Date.now() + 60_000);
  const changedAt = await choose('Hard interval', '× 0.8');

  await waitFor(() => expect(server.get(settingsId)?.hardIntervalMultiplier).toBe(0.8));
  expect(changedAt).toBeGreaterThan(createdAt);
  expect(server.get(settingsId)).toMatchObject({ revisionNotesCount: 15, createdAt, updatedAt: changedAt });
  expect(settingsOnPhone()).toEqual([settingsId]);
});

test.each([
  [
    'the one with the account’s id',
    [
      { id: 'settings-old', createdAt: 1000, revisionNotesCount: 15 },
      { id: settingsId, createdAt: 5000, revisionNotesCount: 25 },
    ],
    settingsId,
  ],
  [
    'the one created first',
    [
      { id: 'settings-a', createdAt: 3000, revisionNotesCount: 15 },
      { id: 'settings-b', createdAt: 2000, revisionNotesCount: 25 },
    ],
    'settings-b',
  ],
  [
    'of two created at once, the one whose id sorts first',
    [
      { id: 'settings-b', createdAt: 2000, revisionNotesCount: 15 },
      { id: 'settings-a', createdAt: 2000, revisionNotesCount: 25 },
    ],
    'settings-a',
  ],
])('with several settings documents, every screen reads and changes %s', async (_, docs, used) => {
  for (const doc of docs) server.save({ ...doc, contentType: 'settings' });
  for (let i = 0; i < 30; i++) dueNote(`n${String(i).padStart(2, '0')}`);
  await renderRouter('./src/app', { initialUrl: '/revise' });
  await waitFor(() => expect(settingsOnPhone()).toHaveLength(2));

  expect(await screen.findByText('Sessions hold up to 25 notes.')).toBeVisible();
  await fireEvent.press(screen.getByRole('tab', { name: 'Profile' }));
  expect(within(row('Notes per session')).getByText('25')).toBeVisible();
  await choose('Notes per session', '5 notes');

  await openRevise();
  expect(screen.getByText('Sessions hold up to 5 notes.')).toBeVisible();
  await waitFor(() => expect(server.get(used)?.revisionNotesCount).toBe(5));
  const other = docs.find((doc) => doc.id !== used)!;
  expect(server.get(other.id)?.revisionNotesCount).toBe(15);
});

test('a choice made offline is kept, and uploads once the phone is back online', async () => {
  setOffline(true);
  for (let i = 0; i < 35; i++) dueNote(`n${String(i).padStart(2, '0')}`);
  await openProfile();

  await choose('Notes per session', '30 notes');
  await act(async () => {});

  expect(within(row('Notes per session')).getByText('30')).toBeVisible();
  expect(server.get(settingsId)).toBeUndefined();
  await openRevise();
  expect(screen.getByText('Sessions hold up to 30 notes.')).toBeVisible();
  await act(async () => setOffline(false));

  await waitFor(() => expect(server.get(settingsId)?.revisionNotesCount).toBe(30));
});

test.each([
  ['before', -60_000, 20],
  ['after', 60_000, 25],
])('when the web creates the settings document %s an offline choice on the phone, both keep the later one', async (_, offset, kept) => {
  setOffline(true);
  await openProfile();
  const pickedAt = await choose('Notes per session', '20 notes');
  server.save({ id: settingsId, contentType: 'settings', revisionNotesCount: 25, createdAt: pickedAt + offset, updatedAt: pickedAt + offset });

  await act(async () => setOffline(false));

  await waitFor(() => expect(within(row('Notes per session')).getByText(String(kept))).toBeVisible());
  await waitFor(() => expect(server.get(settingsId)?.revisionNotesCount).toBe(kept));
  expect(settingsOnPhone()).toEqual([settingsId]);
});

test('a choice after the settings were deleted elsewhere saves that choice alone', async () => {
  server.save({ id: settingsId, contentType: 'settings', revisionNotesCount: 20, hardIntervalMultiplier: 0.5, _deleted: true });
  await openProfile();
  await waitFor(() => expect(settingsOnPhone()).toEqual([settingsId]));
  expect(within(row('Notes per session')).getByText('10')).toBeVisible();

  await choose('Notes per session', '15 notes');

  expect(within(row('Notes per session')).getByText('15')).toBeVisible();
  expect(within(row('Hard interval')).getByText('× 1.0')).toBeVisible();
  await waitFor(() => expect(server.get(settingsId)).toMatchObject({ revisionNotesCount: 15, _deleted: false }));
  expect(server.get(settingsId)).not.toHaveProperty('hardIntervalMultiplier');
});
