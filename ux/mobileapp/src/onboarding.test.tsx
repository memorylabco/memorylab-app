import { BackHandler, DeviceEventEmitter } from 'react-native';
import { act, fireEvent, renderRouter, screen, waitFor, within } from './test/router';

import { aiMode, changeAiMode, createDocument, decks, getDocument, onboardingCompleted, storePull, type Database } from '@memorylab/storage';
import { content, syncCheckpoints } from '@memorylab/storage/schema';
import { openAppDatabase } from './storage/appDatabase';
import { contentChanged } from './storage/useContent';
import { forgetFirstSync } from './sync/firstSync';
import { acceptIdToken, contentServer, network, setOffline, user, type ContentServer } from './test/fakes';
import { onboarded, signedIn } from './test/signedIn';

// The tests run as iOS, which has no back button.
jest.mock('react-native/Libraries/Utilities/BackHandler', () =>
  jest.requireActual('react-native/Libraries/Utilities/BackHandler.android'),
);

const settingsId = `settings-${user.id}`;
const subjects = ['Languages', 'Biology', 'Medicine', 'History', 'Law', 'Programming', 'Maths', 'Psychology', 'Economics', 'Music'];
const ownSubject = 'Add your own, such as Organic chemistry';

const header = (name: string) => screen.queryByRole('header', { name });
const welcome = () => header('Welcome to Memory Lab');
const whatsNew = () => header('Welcome to the new Memory Lab');
const mode = () => header('How should AI file your new notes?');
const learning = () => header('What are you learning?');
const home = () => screen.findByRole('header', { name: 'Memory Lab' });
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.press(button(name));

let db: Database;
let server: ContentServer;

beforeEach(async () => {
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.delete(content).run();
  db.delete(syncCheckpoints).run();
  await signedIn({ onboarded: false });
  // A phone that has pulled before doesn't save a mode for a new account as it syncs.
  storePull(db, user.id, [], { token: null });
  server = network.server = contentServer();
});

const note = (id: string) => createDocument(db, { id, userId: user.id, contentType: 'note', title: id, content: '' });
const deck = (id: string) => createDocument(db, { id, userId: user.id, contentType: 'deck', title: id });

// The server has them already, or the phone would send it each one as it opens.
function holding(notes: number, decksHeld = 0) {
  db.transaction((tx) => {
    for (let i = 0; i < notes; i++) note(`n${i}`);
    for (let i = 0; i < decksHeld; i++) deck(`d${i}`);
    tx.update(content).set({ pendingPush: false }).run();
  });
}

// Holds the phone's requests to the path until the returned release, each request waiting on the hold it arrived under.
function hold(path: string) {
  let release = () => {};
  const until = new Promise<void>((resolve) => {
    release = resolve;
  });
  network.heldPath = { path, until };
  return () => act(async () => release());
}

async function open() {
  await renderRouter('./src/app');
  await waitFor(() => expect(welcome() ?? whatsNew()).toBeVisible());
}

const deckTitles = () => decks(db, user.id).map((one) => one.title).sort();

test('an account that hasn’t completed onboarding sees it in place of Home once its first sync has finished', async () => {
  forgetFirstSync(db, user.id);

  await renderRouter('./src/app');

  expect(await screen.findByRole('header', { name: 'Welcome to Memory Lab' })).toBeVisible();
  expect(screen.queryByRole('tab', { name: 'Home' })).toBeNull();
});

test('an account that completed onboarding on another device opens Home once its first sync has finished', async () => {
  forgetFirstSync(db, user.id);
  server.save({ id: settingsId, contentType: 'settings', onboardingCompleted: true, useAi: true });

  await renderRouter('./src/app');

  expect(await home()).toBeVisible();
  expect(welcome()).toBeNull();
});

test('a first sync that pulls the completed flag, then a later copy of the settings without it, shows onboarding', async () => {
  // The phone’s own settings document would be read before the one the first page brings.
  db.delete(content).run();
  forgetFirstSync(db, user.id);
  server.pageSize = 1;
  server.save({ id: 'settings-v1', contentType: 'settings', onboardingCompleted: true });
  server.save({ id: settingsId, contentType: 'settings', aiMode: 'copilot', useAi: true });
  const releaseFirst = hold('/sync/pull');
  await renderRouter('./src/app');
  const releaseSecond = hold('/sync/pull');
  await releaseFirst();
  await waitFor(() => expect(onboardingCompleted(db, user.id)).toBe(true));

  await releaseSecond();

  expect(await screen.findByRole('header', { name: 'Welcome to Memory Lab' })).toBeVisible();
  expect(onboardingCompleted(db, user.id)).toBe(false);
});

test('a sync that drops the completed flag leaves the app open, and onboarding shows at the next launch', async () => {
  onboarded(db);
  await renderRouter('./src/app');
  expect(await home()).toBeVisible();

  server.save({ id: settingsId, contentType: 'settings', aiMode: 'copilot', useAi: true, updatedAt: Date.now() + 1000 });
  // A reconnect makes the phone sync.
  await act(async () => setOffline(false));
  await waitFor(() => expect(onboardingCompleted(db, user.id)).toBe(false));

  expect(screen.getByRole('header', { name: 'Memory Lab' })).toBeVisible();
  expect(welcome()).toBeNull();
  await screen.unmount();
  await renderRouter('./src/app');
  expect(await screen.findByRole('header', { name: 'Welcome to Memory Lab' })).toBeVisible();
});

test('opening a link before onboarding is completed shows onboarding', async () => {
  await renderRouter('./src/app', { initialUrl: '/profile' });

  expect(await screen.findByRole('header', { name: 'Welcome to Memory Lab' })).toBeVisible();
  expect(header('Profile')).toBeNull();
});

test('an empty account sees Welcome, then the mode, then What are you learning?, with three step dots', async () => {
  await open();

  expect(welcome()).toBeVisible();
  expect(screen.getByLabelText('Step 1 of 3')).toBeVisible();
  expect(screen.getByText('Write down what you learn. Memory Lab connects it to what you know, and brings it back before you forget it.')).toBeVisible();
  for (const feature of ['Capture from +', 'Notes that connect themselves', 'Revision that sticks']) expect(screen.getByText(feature)).toBeVisible();
  await press('Get started');

  expect(mode()).toBeVisible();
  expect(screen.getByLabelText('Step 2 of 3')).toBeVisible();
  await press('Continue');

  expect(learning()).toBeVisible();
  expect(screen.getByLabelText('Step 3 of 3')).toBeVisible();
});

test('an account with notes sees What’s changed, then the mode, with two step dots, and then Home', async () => {
  holding(3, 1);
  await open();

  expect(whatsNew()).toBeVisible();
  expect(welcome()).toBeNull();
  expect(screen.getByLabelText('Step 1 of 2')).toBeVisible();
  for (const feature of ['Your notes connect themselves', 'Revision asks more', 'Capture from +']) expect(screen.getByText(feature)).toBeVisible();
  await press('Continue');

  expect(mode()).toBeVisible();
  expect(screen.getByLabelText('Step 2 of 2')).toBeVisible();
  await press('Continue');

  expect(await home()).toBeVisible();
  expect(onboardingCompleted(db, user.id)).toBe(true);
});

test('What’s changed points to a note for its connections, as the phone has no Connections screen', async () => {
  holding(3, 1);
  await open();

  expect(
    screen.getByText(
      'AI connects each of your notes to related ones, so what you know grows into a graph. Open a note to see its connections. [[Links]] you made stay as they are.',
    ),
  ).toBeVisible();
});

test('an account with only a deck sees Welcome and the mode, and not What are you learning?', async () => {
  holding(0, 1);
  await open();

  expect(welcome()).toBeVisible();
  expect(screen.getByLabelText('Step 1 of 2')).toBeVisible();
  await press('Get started');
  await press('Continue');

  expect(await home()).toBeVisible();
  expect(learning()).toBeNull();
});

test.each([
  [1, 1, 'Your 1 note and 1 deck are on this phone, with their tags and pages.'],
  [1284, 23, 'Your 1,284 notes and 23 decks are on this phone, with their tags and pages.'],
  [2, 0, 'Your 2 notes are on this phone, with their tags and pages.'],
])('What’s changed, with %s notes and %s decks, reads “%s”', async (notes, decksHeld, line) => {
  holding(notes, decksHeld);

  await open();

  expect(screen.getByText(line)).toBeVisible();
});

test('the steps stay those of when onboarding opened, as notes arrive while it shows', async () => {
  await open();

  await act(async () => {
    note('arrived');
    contentChanged();
  });

  expect(welcome()).toBeVisible();
  expect(screen.getByLabelText('Step 1 of 3')).toBeVisible();
  await press('Get started');
  await press('Continue');
  expect(learning()).toBeVisible();
});

test('“Skip setup” shows on Welcome and the mode, not on What are you learning?', async () => {
  await open();
  expect(button('Skip setup')).toBeVisible();
  await press('Get started');
  expect(button('Skip setup')).toBeVisible();
  await press('Continue');

  expect(learning()).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Skip setup' })).toBeNull();
});

test.each([
  ['Welcome', 0, []],
  ['What’s changed', 2, []],
  ['the mode', 0, ['Get started']],
])('“Skip setup” on %s completes onboarding, on every device, and opens Home', async (_, notes, before) => {
  holding(notes);
  await open();
  for (const name of before) await press(name);

  await press('Skip setup');

  expect(await home()).toBeVisible();
  await waitFor(() => expect(server.get(settingsId)?.onboardingCompleted).toBe(true));
  expect(decks(db, user.id)).toEqual([]);
});

test('the mode opens on Autopilot when none is saved, and a screen reader reads each choice as a radio button', async () => {
  await open();
  await press('Get started');

  expect(screen.getByRole('radio', { name: 'Autopilot' })).toBeChecked();
  expect(screen.getByRole('radio', { name: 'Copilot' })).not.toBeChecked();
  expect(screen.getByHintText('AI files your new notes in a deck and tags them for you.')).toBe(screen.getByRole('radio', { name: 'Autopilot' }));
  expect(screen.getByHintText('AI suggests a deck and tags for your new notes, and asks before adding them.')).toBe(
    screen.getByRole('radio', { name: 'Copilot' }),
  );
  expect(within(screen.getByRole('radio', { name: 'Autopilot' })).getByText('Filed')).toBeVisible();
  expect(within(screen.getByRole('radio', { name: 'Copilot' })).getByText('Change')).toBeVisible();
});

test('the mode opens on the one another device saved while the steps before it showed', async () => {
  await open();

  await act(async () => {
    changeAiMode(db, user.id, 'copilot');
    contentChanged();
  });
  await press('Get started');

  expect(screen.getByRole('radio', { name: 'Copilot' })).toBeChecked();
});

test('the mode opens on the one saved', async () => {
  changeAiMode(db, user.id, 'copilot');
  await open();

  await press('Get started');

  expect(screen.getByRole('radio', { name: 'Copilot' })).toBeChecked();
  expect(screen.getByRole('radio', { name: 'Autopilot' })).not.toBeChecked();
});

test('“Continue” on the mode saves Autopilot when it was left picked', async () => {
  holding(1);
  await open();
  await press('Continue');

  await press('Continue');

  expect(await home()).toBeVisible();
  expect(aiMode(db, user.id)).toBe('autopilot');
});

test('“Continue” on the mode saves the one picked before moving on', async () => {
  await open();
  await press('Get started');

  await fireEvent.press(screen.getByRole('radio', { name: 'Copilot' }));
  expect(screen.getByRole('radio', { name: 'Copilot' })).toBeChecked();
  expect(getDocument(db, user.id, settingsId)?.aiMode).toBeUndefined();
  await press('Continue');

  expect(learning()).toBeVisible();
  expect(aiMode(db, user.id)).toBe('copilot');
});

async function openLearning() {
  await open();
  await press('Get started');
  await press('Continue');
  expect(learning()).toBeVisible();
}

const chip = (name: string) => screen.getByRole('checkbox', { name });
const chipNames = () => screen.getAllByRole('checkbox').map((one) => one.props.accessibilityLabel);

test('What are you learning? offers ten subjects, none picked, and tapping one picks or unpicks it', async () => {
  await openLearning();

  expect(chipNames()).toEqual(subjects);
  for (const subject of subjects) expect(chip(subject)).not.toBeChecked();
  expect(button('Create decks')).toBeDisabled();

  await fireEvent.press(chip('Biology'));
  expect(chip('Biology')).toBeChecked();
  expect(button('Create 1 deck')).toBeEnabled();
  await fireEvent.press(chip('Law'));
  expect(button('Create 2 decks')).toBeEnabled();
  await fireEvent.press(chip('Biology'));

  expect(chip('Biology')).not.toBeChecked();
  expect(button('Create 1 deck')).toBeEnabled();
});

async function addOwn(subject: string) {
  const field = screen.getByPlaceholderText(ownSubject);
  await fireEvent.changeText(field, subject);
  await fireEvent(field, 'submitEditing');
}

test('a subject typed and returned shows first, picked, and the field empties', async () => {
  await openLearning();

  await addOwn('Organic chemistry');
  await addOwn('  Spanish ');

  expect(chipNames()).toEqual(['Spanish', 'Organic chemistry', ...subjects]);
  expect(chip('Organic chemistry')).toBeChecked();
  expect(chip('Spanish')).toBeChecked();
  expect(screen.getByPlaceholderText(ownSubject)).toHaveDisplayValue('');
  expect(button('Create 2 decks')).toBeEnabled();
});

test('a subject typed that is already there, in any case, is picked rather than added again', async () => {
  await openLearning();
  await addOwn('Organic chemistry');
  await fireEvent.press(chip('Organic chemistry'));

  await addOwn('biology');
  await addOwn('ORGANIC CHEMISTRY');

  expect(chipNames()).toEqual(['Organic chemistry', ...subjects]);
  expect(chip('Biology')).toBeChecked();
  expect(chip('Organic chemistry')).toBeChecked();
});

test('“Create decks” makes a deck for each subject picked, completes onboarding and opens Home', async () => {
  await openLearning();
  await fireEvent.press(chip('Biology'));
  await addOwn('Organic chemistry');

  await press('Create 2 decks');

  expect(await home()).toBeVisible();
  expect(deckTitles()).toEqual(['Biology', 'Organic chemistry']);
  await waitFor(() => expect(server.get(settingsId)?.onboardingCompleted).toBe(true));
});

test('“I’ll add decks later” completes onboarding and opens Home without making a deck', async () => {
  await openLearning();
  await fireEvent.press(chip('Biology'));

  await press('I’ll add decks later');

  expect(await home()).toBeVisible();
  expect(deckTitles()).toEqual([]);
  await waitFor(() => expect(server.get(settingsId)?.onboardingCompleted).toBe(true));
});

test('once onboarding is completed, the next launch opens Home', async () => {
  holding(1);
  await open();
  await press('Continue');
  await press('Continue');
  expect(await home()).toBeVisible();
  await screen.unmount();

  await renderRouter('./src/app');

  expect(await home()).toBeVisible();
  expect(whatsNew()).toBeNull();
});

test('someone who leaves before the end sees onboarding again from its first step, with the mode they saved picked', async () => {
  await open();
  await press('Get started');
  await fireEvent.press(screen.getByRole('radio', { name: 'Copilot' }));
  await press('Continue');
  expect(learning()).toBeVisible();
  await screen.unmount();

  await renderRouter('./src/app');

  expect(await screen.findByRole('header', { name: 'Welcome to Memory Lab' })).toBeVisible();
  expect(screen.getByLabelText('Step 1 of 3')).toBeVisible();
  await press('Get started');
  expect(screen.getByRole('radio', { name: 'Copilot' })).toBeChecked();
});

test('every step after the first has “Back”, which opens the step before with what was picked on it', async () => {
  await open();
  expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
  await press('Get started');
  await fireEvent.press(screen.getByRole('radio', { name: 'Copilot' }));

  await press('Back');
  expect(welcome()).toBeVisible();
  expect(screen.getByLabelText('Step 1 of 3')).toBeVisible();
  await press('Get started');
  expect(screen.getByRole('radio', { name: 'Copilot' })).toBeChecked();
  await press('Continue');
  await fireEvent.press(chip('Biology'));
  await addOwn('Organic chemistry');
  await fireEvent.changeText(screen.getByPlaceholderText(ownSubject), 'Spanish');

  await press('Back');
  expect(mode()).toBeVisible();
  expect(screen.getByRole('radio', { name: 'Copilot' })).toBeChecked();
  await press('Continue');

  expect(chip('Biology')).toBeChecked();
  expect(chip('Organic chemistry')).toBeChecked();
  expect(screen.getByPlaceholderText(ownSubject)).toHaveDisplayValue('Spanish');
});

// As Android sends its back button and back gesture.
const pressAndroidBack = () => act(async () => void DeviceEventEmitter.emit('hardwareBackPress'));

test('Android’s back opens the step before, and leaves the app from the first', async () => {
  const exit = jest.spyOn(BackHandler, 'exitApp').mockImplementation(() => {});
  await openLearning();

  await pressAndroidBack();
  expect(mode()).toBeVisible();
  await pressAndroidBack();
  expect(welcome()).toBeVisible();
  expect(exit).not.toHaveBeenCalled();
  await pressAndroidBack();

  expect(exit).toHaveBeenCalledTimes(1);
  exit.mockRestore();
});

test('a subject still typed counts as added, and “Create decks” makes its deck', async () => {
  await openLearning();
  const field = screen.getByPlaceholderText(ownSubject);

  await fireEvent.changeText(field, '   ');
  expect(button('Create decks')).toBeDisabled();
  await fireEvent.changeText(field, 'Organic chemistry');
  expect(button('Create 1 deck')).toBeEnabled();
  await fireEvent.press(chip('Biology'));
  await press('Create 2 decks');

  expect(await home()).toBeVisible();
  expect(deckTitles()).toEqual(['Biology', 'Organic chemistry']);
});

test('a subject typed that is already picked counts once', async () => {
  await openLearning();
  await fireEvent.press(chip('Biology'));

  await fireEvent.changeText(screen.getByPlaceholderText(ownSubject), 'biology');
  await press('Create 1 deck');

  expect(await home()).toBeVisible();
  expect(deckTitles()).toEqual(['Biology']);
});
