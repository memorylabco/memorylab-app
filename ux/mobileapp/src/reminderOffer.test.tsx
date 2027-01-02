import { act, fireEvent, renderRouter, screen, waitFor } from './test/router';
import { Platform } from 'react-native';

import { deckSwatches } from '@memorylab/core';
import { answerAi, createDocument, decks, onboardingCompleted, storePull, type Database } from '@memorylab/storage';
import { content, syncCheckpoints } from '@memorylab/storage/schema';
import { saveSession } from './auth/session';
import { saveReminder } from './reminders/dailyReminder';
import { openAppDatabase } from './storage/appDatabase';
import { finishFirstSync, forgetFirstSync } from './sync/firstSync';
import {
  acceptIdToken,
  contentServer,
  network,
  notifications,
  restoreBackupToNewPhone,
  secureStoreReads,
  secureStoreWrites,
  timePicker,
  user,
  type ContentServer,
} from './test/fakes';
import { onboarded, signedIn } from './test/signedIn';

// Monday 2 March 2026, 7:00 am on the phone's clock.
const at = (day: number, hour: number, minute = 0) => new Date(2026, 2, 2 + day, hour, minute);
const now = at(0, 7);

const settingsId = `settings-${user.id}`;
const header = (name: string) => screen.queryByRole('header', { name });
const reminderStep = () => header('Revise a little every day');
const home = () => screen.findByRole('header', { name: 'Memory Lab' });
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.press(button(name));
const stepDots = () => screen.queryByLabelText(/^Step \d+ of \d+$/);

let db: Database;
let server: ContentServer;

beforeEach(async () => {
  jest.useFakeTimers({ now });
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.delete(content).run();
  db.delete(syncCheckpoints).run();
  server = network.server = contentServer();
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

/** A phone that hasn't offered the reminder, signed in to an account that has completed onboarding unless `onboarded` is false. */
async function newPhone({ onboarded: done = true } = {}) {
  await signedIn({ onboarded: done, reminderOffered: false });
  // A phone that has pulled before doesn't save a mode for a new account as it syncs.
  storePull(db, user.id, [], { token: null });
}

async function openAlone() {
  await newPhone();
  await renderRouter('./src/app');
  await waitFor(() => expect(reminderStep()).toBeVisible());
}

async function openAtEndOfOnboarding() {
  await newPhone({ onboarded: false });
  await renderRouter('./src/app');
  expect(await screen.findByRole('header', { name: 'Welcome to Memory Lab' })).toBeVisible();
  await press('Get started');
  await press('Continue');
  await press('I’ll add decks later');
  expect(reminderStep()).toBeVisible();
}

const opens = [
  ['at the end of onboarding', openAtEndOfOnboarding],
  ['on its own', openAlone],
] as const;

function noteDue(id: string, due: Date) {
  createDocument(db, {
    id,
    userId: user.id,
    contentType: 'note',
    title: id,
    content: '',
    reviewData: {
      easeFactor: 2.5,
      interval: 4,
      repetitions: 3,
      nextReviewDate: due.toISOString(),
      lastReviewDate: at(-5, 9).toISOString(),
      createdAt: at(-30, 9).toISOString(),
      updatedAt: at(-5, 9).toISOString(),
    },
  });
}

const reminders = () =>
  notifications.scheduled
    .map((n) => ({ at: new Date(n.trigger.date), body: n.content.body }))
    .sort((a, b) => a.at.getTime() - b.at.getTime());

// iOS's wheel is on the screen; Android's dialog opens from the row showing the time.
async function pickTime(hour: number, minute: number) {
  if (Platform.OS === 'android') await fireEvent.press(screen.getByRole('button', { name: /^Reminder time, / }));
  await act(async () => timePicker.pick(hour, minute));
}

async function openProfile() {
  await fireEvent.press(screen.getByRole('tab', { name: 'Profile' }));
  return screen.findByRole('switch', { name: 'Daily reminder' });
}

async function relaunch() {
  await screen.unmount();
  await renderRouter('./src/app');
}

test('on a phone that hasn’t offered it, an empty account’s onboarding ends with the reminder, as step 4 of 4', async () => {
  await newPhone({ onboarded: false });
  await renderRouter('./src/app');

  expect(await screen.findByRole('header', { name: 'Welcome to Memory Lab' })).toBeVisible();
  expect(screen.getByLabelText('Step 1 of 4')).toBeVisible();
  await press('Get started');
  expect(screen.getByLabelText('Step 2 of 4')).toBeVisible();
  await press('Continue');
  expect(screen.getByLabelText('Step 3 of 4')).toBeVisible();
  await press('I’ll add decks later');

  expect(reminderStep()).toBeVisible();
  expect(screen.getByLabelText('Step 4 of 4')).toBeVisible();
  expect(screen.queryByRole('tab', { name: 'Home' })).toBeNull();
  expect(onboardingCompleted(db, user.id)).toBe(false);
});

test('on a phone that hasn’t offered it, an account with notes sees the reminder after the mode, as step 3 of 3', async () => {
  await newPhone({ onboarded: false });
  noteDue('held', at(10, 9));
  await renderRouter('./src/app');

  expect(await screen.findByRole('header', { name: 'Welcome to the new Memory Lab' })).toBeVisible();
  await press('Continue');
  await press('Continue');

  expect(reminderStep()).toBeVisible();
  expect(screen.getByLabelText('Step 3 of 3')).toBeVisible();
});

test('on a phone that hasn’t offered it, an account that completed onboarding elsewhere sees the reminder on its own after its first sync', async () => {
  await newPhone({ onboarded: false });
  forgetFirstSync(db, user.id);
  server.save({ id: settingsId, contentType: 'settings', onboardingCompleted: true, useAi: true });

  await renderRouter('./src/app');

  await waitFor(() => expect(reminderStep()).toBeVisible());
  expect(stepDots()).toBeNull();
  expect(screen.queryByRole('tab', { name: 'Home' })).toBeNull();
  expect(header('Welcome to Memory Lab')).toBeNull();
});

test.each(opens)('the reminder %s says what it does, shows 8:00 am in a sample notification, and asks nothing yet', async (_, open) => {
  await open();

  expect(screen.getByText('On days when notes are due, Memory Lab reminds you at the time you choose.')).toBeVisible();
  expect(timePicker.shown?.mode).toBe('time');
  expect([timePicker.shown?.value.getHours(), timePicker.shown?.value.getMinutes()]).toEqual([8, 0]);
  expect(screen.getByText('Memory Lab')).toBeVisible();
  expect(screen.getByText('8:00 am')).toBeVisible();
  expect(screen.getByText('12 notes are due for revision.')).toBeVisible();
  expect(button('Remind me at 8:00 am')).toBeVisible();
  expect(button('Not now')).toBeVisible();
  expect(screen.getByText('You can change it in Profile at any time.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Skip setup' })).toBeNull();
  expect(notifications.prompts).toBe(0);
});

test('on iOS, the time picked on the wheel shows in the sample notification and the button', async () => {
  await openAlone();

  await pickTime(18, 30);

  expect(screen.getByText('6:30 pm')).toBeVisible();
  expect(screen.queryByText('8:00 am')).toBeNull();
  expect(button('Remind me at 6:30 pm')).toBeVisible();
});

test('on Android, a row shows the time and opens Android’s time picker, whose time the button follows', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  await openAlone();
  expect(timePicker.shown).toBeUndefined();

  await press('Reminder time, 8:00 am');
  expect(timePicker.shown?.mode).toBe('time');
  await act(async () => timePicker.pick(18, 30));

  expect(timePicker.shown).toBeUndefined();
  expect(button('Reminder time, 6:30 pm')).toBeVisible();
  expect(button('Remind me at 6:30 pm')).toBeVisible();
});

test('cancelling Android’s time picker keeps the time', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  await openAlone();
  await pickTime(18, 30);

  await press('Reminder time, 6:30 pm');
  await act(async () => timePicker.dismiss());

  expect(timePicker.shown).toBeUndefined();
  expect(button('Remind me at 6:30 pm')).toBeVisible();
});

test.each(['ios', 'android'] as const)(
  'on %s, “Remind me at” the time picked asks for notifications, turns the reminder on at that time and opens Home',
  async (os) => {
    jest.replaceProperty(Platform, 'OS', os);
    noteDue('due', at(-1, 9));
    await openAlone();
    await pickTime(18, 30);

    await press('Remind me at 6:30 pm');

    expect(await home()).toBeVisible();
    expect(notifications.prompts).toBe(1);
    await waitFor(() => expect(reminders()).toEqual(Array.from({ length: 7 }, (_, day) => ({ at: at(day, 18, 30), body: '1 note is due for revision.' }))));
    expect(await openProfile()).toBeChecked();
    expect(button('Reminder time, 6:30 pm')).toBeVisible();
  },
);

test.each(opens)('“Not now” tapped while “Remind me” is still saving the reminder %s changes nothing', async (_, open) => {
  await open();
  noteDue('due', at(-1, 9));
  let release = () => {};
  secureStoreWrites.held = new Promise<void>((resolve) => (release = resolve));

  await press('Remind me at 8:00 am');
  await press('Not now');

  expect(reminderStep()).toBeVisible();
  await act(async () => release());
  expect(await home()).toBeVisible();
  await waitFor(() => expect(reminders()).toHaveLength(7));
  expect(await openProfile()).toBeChecked();
});

test('refusing notifications leaves the reminder off, and Profile shows it off', async () => {
  notifications.answer = 'denied';
  noteDue('due', at(-1, 9));
  await openAlone();

  await press('Remind me at 8:00 am');

  expect(await home()).toBeVisible();
  expect(notifications.prompts).toBe(1);
  expect(reminders()).toEqual([]);
  expect(await openProfile()).not.toBeChecked();
});

test('“Not now” asks nothing, leaves the reminder off and opens Home', async () => {
  noteDue('due', at(-1, 9));
  await openAlone();
  await pickTime(18, 30);

  await press('Not now');

  expect(await home()).toBeVisible();
  expect(notifications.prompts).toBe(0);
  expect(reminders()).toEqual([]);
  expect(await openProfile()).not.toBeChecked();
  expect(button('Reminder time, 8:00 am')).toBeVisible();
});

test.each(['Remind me at 8:00 am', 'Not now'])('“%s” at the end of onboarding completes it, on every device, and opens Home', async (answer) => {
  await openAtEndOfOnboarding();

  await press(answer);

  expect(await home()).toBeVisible();
  expect(onboardingCompleted(db, user.id)).toBe(true);
  await waitFor(() => expect(server.get(settingsId)?.onboardingCompleted).toBe(true));
});

test.each(opens.flatMap(([where, open]) => ['Remind me at 8:00 am', 'Not now'].map((answer) => [answer, where, open] as const)))(
  'after “%s” on the reminder %s, the next launch opens Home',
  async (answer, _, open) => {
    await open();
    await press(answer);
    expect(await home()).toBeVisible();

    await relaunch();

    expect(await home()).toBeVisible();
    expect(reminderStep()).toBeNull();
  },
);

test('“Back” on the reminder at the end of onboarding opens the step before, and keeps the time picked', async () => {
  await openAtEndOfOnboarding();
  await pickTime(18, 30);

  await press('Back');
  expect(header('What are you learning?')).toBeVisible();
  await press('I’ll add decks later');

  expect(button('Remind me at 6:30 pm')).toBeVisible();
});

test('the reminder on its own has no “Back”', async () => {
  await openAlone();

  expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
});

test('“Back” from the reminder shows the decks made as picked and fixed, and makes only those picked after', async () => {
  await newPhone({ onboarded: false });
  await renderRouter('./src/app');
  expect(await screen.findByRole('header', { name: 'Welcome to Memory Lab' })).toBeVisible();
  await press('Get started');
  await press('Continue');
  const chip = (name: string) => screen.getByRole('checkbox', { name });
  await fireEvent.press(chip('Biology'));
  await press('Create 1 deck');
  expect(reminderStep()).toBeVisible();

  await press('Back');
  expect(chip('Biology')).toBeChecked();
  expect(chip('Biology')).toBeDisabled();
  await press('Continue');
  expect(reminderStep()).toBeVisible();
  await press('Back');
  await fireEvent.press(chip('Law'));
  await press('Create 1 deck');
  expect(reminderStep()).toBeVisible();
  await press('Not now');

  expect(await home()).toBeVisible();
  expect(decks(db, user.id).map((one) => one.title).sort()).toEqual(['Biology', 'Law']);
});

test('decks made after going back from the reminder take the colours after those already used', async () => {
  await newPhone({ onboarded: false });
  await renderRouter('./src/app');
  expect(await screen.findByRole('header', { name: 'Welcome to Memory Lab' })).toBeVisible();
  await press('Get started');
  await press('Continue');
  const pick = (name: string) => fireEvent.press(screen.getByRole('checkbox', { name }));
  await pick('Biology');
  await press('Create 1 deck');
  await press('Back');

  await pick('Languages');
  await fireEvent.changeText(screen.getByPlaceholderText('Add your own, such as Organic chemistry'), 'Spanish');
  await press('Create 2 decks');

  const colours = Object.fromEntries(decks(db, user.id).map((one) => [one.title, one.customization]));
  expect(colours).toMatchObject({
    Biology: { color: deckSwatches[0].hex },
    Spanish: { color: deckSwatches[1].hex },
    Languages: { color: deckSwatches[2].hex },
  });
});

test('“Back” tapped while “Remind me” is still saving the reminder changes nothing', async () => {
  await openAtEndOfOnboarding();
  let release = () => {};
  secureStoreWrites.held = new Promise<void>((resolve) => (release = resolve));

  await press('Remind me at 8:00 am');
  await press('Back');

  expect(reminderStep()).toBeVisible();
  await act(async () => release());
  expect(await home()).toBeVisible();
  expect(onboardingCompleted(db, user.id)).toBe(true);
});

test('“Skip setup” leaves the reminder off, and the phone doesn’t offer it after', async () => {
  await newPhone({ onboarded: false });
  await renderRouter('./src/app');
  expect(await screen.findByRole('header', { name: 'Welcome to Memory Lab' })).toBeVisible();

  await press('Skip setup');

  expect(await home()).toBeVisible();
  expect(reminderStep()).toBeNull();
  expect(notifications.prompts).toBe(0);
  expect(await openProfile()).not.toBeChecked();
  await relaunch();
  expect(await home()).toBeVisible();
  expect(reminderStep()).toBeNull();
});

test('someone who leaves the reminder on its own without answering sees it again on their next open', async () => {
  await openAlone();

  await relaunch();

  await waitFor(() => expect(reminderStep()).toBeVisible());
  expect(screen.queryByRole('tab', { name: 'Home' })).toBeNull();
});

test('someone who leaves the reminder at the end of onboarding without answering sees onboarding again, ending with it', async () => {
  await openAtEndOfOnboarding();

  await relaunch();

  expect(await screen.findByRole('header', { name: 'Welcome to Memory Lab' })).toBeVisible();
  expect(screen.getByLabelText('Step 1 of 4')).toBeVisible();
});

test.each(['Remind me at 8:00 am', 'Not now'])('an iPhone restored from the backup of one that answered “%s” offers the reminder', async (answer) => {
  await openAlone();
  await press(answer);
  expect(await home()).toBeVisible();
  await screen.unmount();

  restoreBackupToNewPhone();
  await renderRouter('./src/app');

  await waitFor(() => expect(reminderStep()).toBeVisible());
});

test('a phone that offered the reminder to one account doesn’t offer it to another', async () => {
  await openAlone();
  await press('Not now');
  expect(await home()).toBeVisible();
  await screen.unmount();

  const other = 'uid-2';
  finishFirstSync(db, other);
  answerAi(db, other, true);
  onboarded(db, other);
  acceptIdToken('other-id-token');
  await saveSession({
    user: { ...user, id: other },
    idToken: 'other-id-token',
    refreshToken: 'other-refresh-token',
    expiresAt: Date.now() + 60 * 60 * 1000,
  });
  await renderRouter('./src/app');

  expect(await home()).toBeVisible();
  expect(reminderStep()).toBeNull();
});

test('a phone with the reminder already on doesn’t offer it to an account that completed onboarding', async () => {
  await newPhone();
  await saveReminder({ on: true, hour: 7, minute: 15 });

  await renderRouter('./src/app');

  expect(await home()).toBeVisible();
  expect(reminderStep()).toBeNull();
});

test('a phone with the reminder already on ends onboarding without it', async () => {
  await newPhone({ onboarded: false });
  await saveReminder({ on: true, hour: 7, minute: 15 });
  await renderRouter('./src/app');

  expect(await screen.findByRole('header', { name: 'Welcome to Memory Lab' })).toBeVisible();
  expect(screen.getByLabelText('Step 1 of 3')).toBeVisible();
  await press('Get started');
  await press('Continue');
  await press('I’ll add decks later');

  expect(await home()).toBeVisible();
  expect(reminderStep()).toBeNull();
});

test('a phone with the reminder turned off in Profile doesn’t offer it', async () => {
  await newPhone();
  await saveReminder({ on: false, hour: 7, minute: 15 });

  await renderRouter('./src/app');

  expect(await home()).toBeVisible();
  expect(reminderStep()).toBeNull();
});

test('a phone that can’t read whether it has offered the reminder opens Home', async () => {
  await newPhone();
  secureStoreReads.failKey = 'reminderOffered';

  await renderRouter('./src/app');

  expect(await home()).toBeVisible();
  expect(reminderStep()).toBeNull();
});
