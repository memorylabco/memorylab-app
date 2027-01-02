import { and, eq } from 'drizzle-orm';
import { act, fireEvent, renderRouter, screen, waitFor, within } from './test/router';

import { gapNames, ratingGaps, schedulingSettings, type ContentDocument } from '@memorylab/core';
import { createDocument, getDocument, type Database } from '@memorylab/storage';
import { openAppDatabase } from './storage/appDatabase';
import { forgetFirstSync } from './sync/firstSync';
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

function dueNote(id: string, interval = 4, topicId: string | null = null) {
  return createDocument(db, {
    id,
    userId: user.id,
    contentType: 'note',
    title: id,
    topicId,
    content: '',
    reviewData: { easeFactor: 2.5, interval, repetitions: 3, nextReviewDate: new Date(Date.now() - day).toISOString() },
  });
}

// A note last reviewed under ASRS, `interval` days ago.
function reviewedNote(id: string, interval: number) {
  return createDocument(db, {
    id,
    userId: user.id,
    contentType: 'note',
    title: id,
    content: '',
    reviewData: {
      easeFactor: 2.5,
      interval,
      repetitions: 3,
      lastReviewDate: new Date(Date.now() - interval * day).toISOString(),
      nextReviewDate: new Date(Date.now() - day).toISOString(),
    },
  });
}

const gapShown = (note: ContentDocument, rating: 'Hard' | 'Easy', settings: Record<string, unknown>) => {
  const { Hard, Easy } = ratingGaps(note.reviewData, schedulingSettings(settings));
  return `again in ${gapNames({ Hard, Easy })[rating]}`;
};

const row = (setting: string) => screen.getByRole('button', { name: new RegExp(`^${setting}`) });

const settingsOnPhone = () =>
  db
    .select({ id: content.id })
    .from(content)
    .where(and(eq(content.userId, user.id), eq(content.contentType, 'settings')))
    .all()
    .map((doc) => doc.id);

// Opened from Home, as a link opened during the first sync is lost.
async function openProfile() {
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('tab', { name: 'Profile' }));
  await screen.findByRole('header', { name: 'Profile' });
}

// The phone's first sync of an account whose settings the web saved, where onboarding was completed.
function firstSyncOf(...docs: (Record<string, unknown> & { id: string })[]) {
  for (const doc of docs) server.save({ ...doc, contentType: 'settings', onboardingCompleted: true, useAi: true });
  db.delete(content)
    .where(and(eq(content.userId, user.id), eq(content.contentType, 'settings')))
    .run();
  forgetFirstSync(db, user.id);
}

type Picker = 'Notes per session' | 'Target recall' | 'Longest gap';

async function openPicker(setting: Picker) {
  await fireEvent.press(row(setting));
  expect(await screen.findByRole('header', { name: setting })).toBeVisible();
}

async function choose(setting: Picker, option: string) {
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

async function revealFirstCard() {
  await openRevise();
  await fireEvent.press(screen.getByRole('button', { name: /^Start/ }));
  await fireEvent.press(screen.getByRole('button', { name: 'Show note' }));
}

const forgotSwitch = () => screen.getByRole('switch', { name: 'Forgot button' });

test('Profile shows ten notes per session, 90% target recall, a longest gap of 1 year and no Forgot button when nothing is saved', async () => {
  await openProfile();

  expect(within(row('Notes per session')).getByText('10')).toBeVisible();
  expect(within(row('Target recall')).getByText('90%')).toBeVisible();
  expect(within(row('Longest gap')).getByText('1 year')).toBeVisible();
  expect(forgotSwitch()).not.toBeChecked();
  expect(screen.queryByRole('button', { name: /^Hard interval/ })).toBeNull();
});

test('Profile shows the values saved on the web, even ones the phone does not offer', async () => {
  firstSyncOf({ id: 'settings-web', revisionNotesCount: 12, targetRecall: 0.8, longestGapDays: 1095, forgotButton: true });

  await openProfile();

  await waitFor(() => expect(within(row('Notes per session')).getByText('12')).toBeVisible());
  expect(within(row('Target recall')).getByText('80%')).toBeVisible();
  expect(within(row('Longest gap')).getByText('3 years')).toBeVisible();
  expect(forgotSwitch()).toBeChecked();
});

test('notes per session offers 5 to 30 and All due, and the next session holds the number picked', async () => {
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
    'All due',
  ]);
  expect(screen.getByRole('radio', { name: '10 notes' })).toBeChecked();
  await fireEvent.press(screen.getByRole('button', { name: 'Back to profile' }));
  await choose('Notes per session', '20 notes');

  expect(within(row('Notes per session')).getByText('20')).toBeVisible();
  await openRevise();
  expect(screen.getByText(/^Sessions hold up to 20 notes\./)).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: /^Start · 20 notes/ }));
  expect(screen.getByText('Card 1 of 20')).toBeVisible();
});

test('All due uploads 0, the value v2 saves, and the next session holds every note due in the decks picked', async () => {
  createDocument(db, { id: 'verbs', userId: user.id, contentType: 'deck', title: 'Spanish verbs' });
  for (let i = 0; i < 35; i++) dueNote(`n${i}`, 4, 'verbs');
  dueNote('loose');
  await openProfile();

  await choose('Notes per session', 'All due');

  expect(within(row('Notes per session')).getByText('All due')).toBeVisible();
  await waitFor(() => expect(server.get(settingsId)?.revisionNotesCount).toBe(0));
  await openRevise();
  expect(screen.queryByText(/^Sessions hold up to/)).toBeNull();
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Ungrouped' }));
  await fireEvent.press(screen.getByRole('button', { name: /^Start · 35 notes/ }));
  expect(screen.getByText('Card 1 of 35')).toBeVisible();
});

test('All due saved by v2 shows on Profile and as the choice made', async () => {
  firstSyncOf({ id: 'settings-web', revisionNotesCount: 0 });

  await openProfile();

  await waitFor(() => expect(within(row('Notes per session')).getByText('All due')).toBeVisible());
  await openPicker('Notes per session');
  expect(screen.getByRole('radio', { name: 'All due' })).toBeChecked();
});

test('target recall offers 80% to 95%, and the next rating’s gaps follow the one picked, whatever the Hard interval', async () => {
  firstSyncOf({ id: 'settings-web', hardIntervalMultiplier: 0.5 });
  const note = reviewedNote('n1', 10);
  await openProfile();
  await waitFor(() => expect(getDocument(db, user.id, 'settings-web')).toBeDefined());
  await openPicker('Target recall');

  expect(screen.getAllByRole('radio').map((radio) => radio.props.accessibilityLabel)).toEqual(['80%', '85%', '90%', '95%']);
  expect(screen.getByRole('radio', { name: '90%' })).toBeChecked();
  await fireEvent.press(screen.getByRole('button', { name: 'Back to profile' }));
  await choose('Target recall', '95%');

  expect(within(row('Target recall')).getByText('95%')).toBeVisible();
  await waitFor(() => expect(server.get('settings-web')?.targetRecall).toBe(0.95));
  const hard = gapShown(note, 'Hard', { targetRecall: 0.95 });
  expect(hard).not.toBe(gapShown(note, 'Hard', {}));
  await revealFirstCard();
  expect(screen.getByRole('button', { name: `Hard, ${hard}` })).toBeVisible();
  expect(screen.getByRole('button', { name: `Easy, ${gapShown(note, 'Easy', { targetRecall: 0.95 })}` })).toBeVisible();
});

test('the longest gap offers 1 year to no limit, and the next rating’s gap stays within the one picked', async () => {
  const note = reviewedNote('n1', 300);
  await openProfile();
  await openPicker('Longest gap');

  expect(screen.getAllByRole('radio').map((radio) => radio.props.accessibilityLabel)).toEqual(['1 year', '2 years', '3 years', 'No limit']);
  expect(screen.getByRole('radio', { name: '1 year' })).toBeChecked();
  await fireEvent.press(screen.getByRole('button', { name: 'Back to profile' }));
  await choose('Longest gap', 'No limit');

  expect(within(row('Longest gap')).getByText('No limit')).toBeVisible();
  await waitFor(() => expect(server.get(settingsId)?.longestGapDays).toBe(36500));
  await revealFirstCard();
  await fireEvent.press(screen.getByRole('button', { name: `Easy, ${gapShown(note, 'Easy', { longestGapDays: 36500 })}` }));
  expect(getDocument(db, user.id, 'n1')?.reviewData.interval).toBeGreaterThan(365);
});

test('with the longest gap left at 1 year, no rating gives a longer gap', async () => {
  reviewedNote('n1', 300);
  await openProfile();

  await revealFirstCard();
  await fireEvent.press(screen.getByRole('button', { name: 'Easy, again in 1 year' }));

  expect(getDocument(db, user.id, 'n1')?.reviewData.interval).toBe(365);
});

test.each([
  ['Target recall', '80%', 'targetRecall', 0.8],
  ['Target recall', '85%', 'targetRecall', 0.85],
  ['Target recall', '95%', 'targetRecall', 0.95],
  ['Longest gap', '2 years', 'longestGapDays', 730],
  ['Longest gap', '3 years', 'longestGapDays', 1095],
] as const)('picking %s %s uploads %s %s, the value every app reads', async (setting, option, field, value) => {
  await openProfile();

  await choose(setting, option);

  expect(within(row(setting)).getByText(option)).toBeVisible();
  await waitFor(() => expect(server.get(settingsId)?.[field]).toBe(value));
});

test('turning the Forgot button on uploads it and offers Forgot in the next session, and turning it off takes it away', async () => {
  reviewedNote('n1', 10);
  await openProfile();

  await fireEvent.press(forgotSwitch());

  expect(forgotSwitch()).toBeChecked();
  await waitFor(() => expect(server.get(settingsId)?.forgotButton).toBe(true));
  await revealFirstCard();
  expect(screen.getByRole('button', { name: 'Forgot, again in 1 day' })).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'End session' }));
  await fireEvent.press(screen.getByRole('tab', { name: 'Profile' }));

  await fireEvent.press(forgotSwitch());

  expect(forgotSwitch()).not.toBeChecked();
  await waitFor(() => expect(server.get(settingsId)?.forgotButton).toBe(false));
  await revealFirstCard();
  expect(screen.queryByRole('button', { name: /^Forgot/ })).toBeNull();
});

test('a change on the phone updates the web’s settings document and keeps every setting it did not change', async () => {
  firstSyncOf({ id: 'settings-web', ...webSettings, revisionNotesCount: 10, hardIntervalMultiplier: 0.8 });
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
    onboardingCompleted: true,
    useAi: true,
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

test('a choice saves in the account’s settings document, which the web reads, and the next choice changes that one', async () => {
  // An account the server holds notes of, for which the phone saves no mode as it syncs.
  server.save({ id: 'n1', title: 'From v1' });
  await openProfile();

  const pickedAt = await choose('Notes per session', '15 notes');
  await waitFor(() => expect(server.get(settingsId)?.revisionNotesCount).toBe(15));
  expect(server.get(settingsId)).toEqual({
    id: settingsId,
    userId: user.id,
    contentType: 'settings',
    onboardingCompleted: true,
    useAi: true,
    revisionNotesCount: 15,
    createdAt: expect.any(Number),
    updatedAt: pickedAt,
    _deleted: false,
    serverEtag: expect.any(String),
  });
  const { createdAt } = server.get(settingsId)!;

  jest.setSystemTime(Date.now() + 60_000);
  const changedAt = await choose('Target recall', '85%');

  await waitFor(() => expect(server.get(settingsId)?.targetRecall).toBe(0.85));
  expect(changedAt).toBeGreaterThan(pickedAt);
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
  firstSyncOf(...docs);
  for (let i = 0; i < 30; i++) dueNote(`n${String(i).padStart(2, '0')}`);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('tab', { name: 'Revise' }));
  await waitFor(() => expect(settingsOnPhone()).toHaveLength(2));

  expect(await screen.findByText(/^Sessions hold up to 25 notes\./)).toBeVisible();
  await fireEvent.press(screen.getByRole('tab', { name: 'Profile' }));
  expect(within(row('Notes per session')).getByText('25')).toBeVisible();
  await choose('Notes per session', '5 notes');

  await openRevise();
  expect(screen.getByText(/^Sessions hold up to 5 notes\./)).toBeVisible();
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
  expect(screen.getByText(/^Sessions hold up to 30 notes\./)).toBeVisible();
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
  expect(within(row('Target recall')).getByText('90%')).toBeVisible();
  await waitFor(() => expect(server.get(settingsId)).toMatchObject({ revisionNotesCount: 15, _deleted: false }));
  expect(server.get(settingsId)).not.toHaveProperty('hardIntervalMultiplier');
});
