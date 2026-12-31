import { act, fireEvent, renderRouter, screen, waitFor } from './test/router';
import { AppState, Linking, Platform, type AppStateStatus } from 'react-native';

import { createDocument, type Database } from '@memorylab/storage';
import { openAppDatabase } from './storage/appDatabase';
import { content, syncCheckpoints } from '@memorylab/storage/schema';
import { acceptIdToken, contentServer, network, notifications, secureStoreReads, timePicker, user } from './test/fakes';
import { signedIn } from './test/signedIn';
import { restoreTimeZone, setTimeZone } from './test/timeZone';

// Monday 2 March 2026, 7:00 am on the phone's clock.
const at = (day: number, hour: number, minute = 0) => new Date(2026, 2, 2 + day, hour, minute);
const now = at(0, 7);

let db: Database;

beforeEach(async () => {
  jest.useFakeTimers({ now });
  db = await openAppDatabase();
  db.delete(content).run();
  db.delete(syncCheckpoints).run();
  await signedIn();
});

afterEach(() => {
  restoreTimeZone();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

function note(id: string, due: Date) {
  return createDocument(db, {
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

// What the phone will show, and when.
const reminders = () =>
  notifications.scheduled
    .map((n) => ({ at: new Date(n.trigger.date), body: n.content.body }))
    .sort((a, b) => a.at.getTime() - b.at.getTime());

const days = (from: number, to: number, hour = 8, minute = 0) =>
  Array.from({ length: to - from + 1 }, (_, i) => at(from + i, hour, minute));

const reminderSwitch = () => screen.getByRole('switch', { name: 'Daily reminder' });

async function openProfile() {
  await renderRouter('./src/app', { initialUrl: '/profile' });
  return screen.findByRole('switch', { name: 'Daily reminder' });
}

async function turnOn() {
  await fireEvent.press(await openProfile());
}

function appState() {
  const listeners = new Set<(state: AppStateStatus) => void>();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    listeners.add(listener);
    return { remove: () => listeners.delete(listener) };
  });
  return () => act(async () => listeners.forEach((listener) => listener('active')));
}

const allNotes = days(0, 6).map((day) => ({ at: day, body: '1 note is due for revision.' }));

test('reminders start off at 8:00 am, and the app asks nothing until they are turned on', async () => {
  note('due', at(-1, 9));
  await renderRouter('./src/app', { initialUrl: '/' });
  await fireEvent.press(await screen.findByRole('tab', { name: 'Profile' }));

  expect(reminderSwitch()).not.toBeChecked();
  expect(screen.getByRole('button', { name: 'Reminder time, 8:00 am' })).toBeVisible();
  expect(notifications.prompts).toBe(0);
  expect(reminders()).toEqual([]);
});

test.each(['ios', 'android'] as const)(
  'on %s, turning the reminder on asks to notify, then reminds at 8:00 am on each of the coming 7 days with notes due that day, saying how many',
  async (os) => {
    jest.replaceProperty(Platform, 'OS', os);
    note('tue-9pm', at(1, 21));
    note('thu-midnight', at(3, 0));
    note('thu-7am', at(3, 7));
    note('next-month', at(30, 8));

    await turnOn();

    await waitFor(() =>
      expect(reminders()).toEqual([
        ...days(1, 2).map((day) => ({ at: day, body: '1 note is due for revision.' })),
        ...days(3, 6).map((day) => ({ at: day, body: '3 notes are due for revision.' })),
      ]),
    );
    expect(notifications.prompts).toBe(1);
    expect(reminderSwitch()).toBeChecked();
  },
);

test('refusing notifications keeps the reminder off and says how to allow them in Settings', async () => {
  notifications.answer = 'denied';
  note('due', at(-1, 9));
  const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue();

  await turnOn();

  expect(await screen.findByText('Memory Lab can’t send notifications. Allow them in Settings, then turn this on.')).toBeVisible();
  expect(reminderSwitch()).not.toBeChecked();
  expect(reminders()).toEqual([]);
  await fireEvent.press(screen.getByRole('button', { name: 'Open Settings' }));
  expect(openSettings).toHaveBeenCalled();
});

test('a reminder the phone stops allowing shows as off with how to allow it, and comes back once allowed', async () => {
  const comeBack = appState();
  note('due', at(-1, 9));
  await turnOn();
  await waitFor(() => expect(reminders()).toEqual(allNotes));

  notifications.permission = 'denied';
  await comeBack();

  expect(await screen.findByText('Memory Lab can’t send notifications. Allow them in Settings, then turn this on.')).toBeVisible();
  expect(reminderSwitch()).not.toBeChecked();
  await waitFor(() => expect(reminders()).toEqual([]));

  notifications.permission = 'granted';
  await comeBack();

  await waitFor(() => expect(reminderSwitch()).toBeChecked());
  expect(screen.queryByText(/can’t send notifications/)).toBeNull();
  await waitFor(() => expect(reminders()).toEqual(allNotes));
});

test.each(['ios', 'android'] as const)(
  'on %s, changing the time opens a picker, and the reminders move to the time picked, after a restart too',
  async (os) => {
    jest.replaceProperty(Platform, 'OS', os);
    note('due', at(-1, 9));
    await turnOn();
    await waitFor(() => expect(reminders()).toEqual(allNotes));

    await fireEvent.press(screen.getByRole('button', { name: 'Reminder time, 8:00 am' }));
    await act(async () => timePicker.pick(18, 30));
    // Android's dialog closes once a time is picked; iOS's wheel stays until Done.
    if (os === 'ios') await fireEvent.press(screen.getByRole('button', { name: 'Done' }));

    expect(timePicker.shown).toBeUndefined();
    expect(screen.getByRole('button', { name: 'Reminder time, 6:30 pm' })).toBeVisible();
    await waitFor(() => expect(reminders().map((r) => r.at)).toEqual(days(0, 6, 18, 30)));
    await screen.unmount();

    await openProfile();
    expect(await screen.findByRole('button', { name: 'Reminder time, 6:30 pm' })).toBeVisible();
    expect(reminderSwitch()).toBeChecked();
  },
);

test('cancelling Android’s time picker keeps the time', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  await openProfile();

  await fireEvent.press(screen.getByRole('button', { name: 'Reminder time, 8:00 am' }));
  await act(async () => timePicker.dismiss());

  expect(timePicker.shown).toBeUndefined();
  expect(screen.getByRole('button', { name: 'Reminder time, 8:00 am' })).toBeVisible();
});

test('answering a note in Revise takes it out of the coming reminders', async () => {
  note('due-now', at(-1, 9));
  note('thursday', at(3, 7));
  await turnOn();
  await waitFor(() =>
    expect(reminders()).toEqual([
      ...days(0, 2).map((day) => ({ at: day, body: '1 note is due for revision.' })),
      ...days(3, 6).map((day) => ({ at: day, body: '2 notes are due for revision.' })),
    ]),
  );

  await fireEvent.press(screen.getByRole('tab', { name: 'Revise' }));
  await fireEvent.press(screen.getByRole('button', { name: /^Start/ }));
  await fireEvent.press(screen.getByRole('button', { name: 'Show note' }));
  await fireEvent.press(screen.getByRole('button', { name: /^Easy/ }));

  await waitFor(() => expect(reminders()).toEqual(days(3, 6).map((day) => ({ at: day, body: '1 note is due for revision.' }))));
});

test('notes a sync pulls in are counted in the reminders', async () => {
  acceptIdToken('stored-id-token');
  const server = (network.server = contentServer());
  await turnOn();
  await waitFor(() => expect(reminderSwitch()).toBeChecked());
  expect(reminders()).toEqual([]);

  server.save({ id: 'from-the-web', title: 'From the web', content: '', reviewData: { nextReviewDate: at(-1, 9).toISOString() } });
  await act(async () => jest.advanceTimersByTime(60_000));

  await waitFor(() => expect(reminders()).toEqual(allNotes));
});

test.each([
  [
    'launching the app',
    async () => {
      await screen.unmount();
      await signedIn();
      await renderRouter('./src/app', { initialUrl: '/' });
    },
  ],
  ['coming back to the app', async (comeBack: () => Promise<void>) => comeBack()],
])('%s moves the reminders on to the coming 7 days', async (_, resume) => {
  const comeBack = appState();
  note('due', at(-1, 9));
  await turnOn();
  await waitFor(() => expect(reminders()).toEqual(allNotes));

  jest.setSystemTime(at(2, 12));
  await resume(comeBack);

  await waitFor(() => expect(reminders().map((r) => r.at)).toEqual(days(3, 9)));
});

test('coming back to the app in another time zone moves the reminders to its days and its 8:00 am', async () => {
  setTimeZone('Europe/London');
  jest.setSystemTime(new Date('2026-03-02T07:00:00.000Z'));
  await signedIn();
  const comeBack = appState();
  // 11 pm on Tuesday in London, which is Wednesday in Tokyo.
  note('late', new Date('2026-03-03T23:00:00.000Z'));
  await turnOn();
  await waitFor(() => expect(reminders()[0]?.at).toEqual(new Date('2026-03-03T08:00:00.000Z')));

  setTimeZone('Asia/Tokyo');
  await comeBack();

  await waitFor(() => expect(reminders()[0]?.at).toEqual(new Date('2026-03-03T23:00:00.000Z')));
});

test('turning the reminder off cancels every reminder', async () => {
  note('due', at(-1, 9));
  await turnOn();
  await waitFor(() => expect(reminders()).toEqual(allNotes));

  await fireEvent.press(reminderSwitch());

  await waitFor(() => expect(reminders()).toEqual([]));
  expect(reminderSwitch()).not.toBeChecked();
  await screen.unmount();
  await openProfile();
  expect(reminderSwitch()).not.toBeChecked();
  expect(reminders()).toEqual([]);
});

test.each([
  ['signing out', async () => fireEvent.press(screen.getByRole('button', { name: 'Sign out' }))],
  [
    'deleting the account',
    async () => {
      await fireEvent.press(screen.getByRole('button', { name: 'Delete account…' }));
      await fireEvent.press(screen.getByRole('checkbox', { name: 'I understand this can’t be undone.' }));
      await fireEvent.press(screen.getByRole('button', { name: 'Delete my account' }));
    },
  ],
])('%s cancels every reminder', async (_, leave) => {
  acceptIdToken('stored-id-token');
  network.server = contentServer();
  note('due', at(-1, 9));
  await turnOn();
  await waitFor(() => expect(reminders()).toEqual(allNotes));

  await leave();

  expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeVisible();
  await waitFor(() => expect(reminders()).toEqual([]));
});

test('a sign-in the server no longer accepts cancels every reminder', async () => {
  note('due', at(-1, 9));
  await turnOn();
  await waitFor(() => expect(reminders()).toEqual(allNotes));

  jest.setSystemTime(at(0, 9));
  await act(async () => jest.advanceTimersByTime(60_000));

  expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeVisible();
  await waitFor(() => expect(reminders()).toEqual([]));
});

test('a reminder the phone fails to schedule shows as off and says so, and turning it on again schedules it', async () => {
  note('tomorrow', at(1, 7));
  notifications.scheduleFails = true;

  await turnOn();

  expect(await screen.findByText('Memory Lab couldn’t schedule the reminder on this phone. Turn it on to try again.')).toBeVisible();
  expect(reminderSwitch()).not.toBeChecked();
  await fireEvent.press(screen.getByRole('tab', { name: 'Revise' }));
  expect(screen.getByText('Nothing is due right now.')).toBeVisible();

  notifications.scheduleFails = false;
  await fireEvent.press(screen.getByRole('tab', { name: 'Profile' }));
  await fireEvent.press(reminderSwitch());

  await waitFor(() => expect(reminders()).toEqual(days(1, 6).map((day) => ({ at: day, body: '1 note is due for revision.' }))));
  expect(reminderSwitch()).toBeChecked();
  expect(screen.queryByText(/couldn’t schedule/)).toBeNull();
});

test.each([
  [
    'on',
    'Memory Lab couldn’t schedule the reminder on this phone. Turn it on to try again.',
    [],
    allNotes,
  ],
  [
    'off',
    'Memory Lab couldn’t cancel this phone’s reminders yet. It will try again when you next open the app.',
    allNotes,
    [],
  ],
])('turning the reminder %s while the phone can’t read it back says so, and takes effect once it can', async (_, said, before, after) => {
  const comeBack = appState();
  note('due', at(-1, 9));
  await openProfile();
  if (before.length) {
    await fireEvent.press(reminderSwitch());
    await waitFor(() => expect(reminders()).toEqual(before));
  }
  secureStoreReads.fail = true;

  await fireEvent.press(reminderSwitch());

  expect(await screen.findByText(said)).toBeVisible();
  expect(reminderSwitch()).not.toBeChecked();
  secureStoreReads.fail = false;
  await comeBack();
  await waitFor(() => expect(reminders()).toEqual(after));
  expect(screen.queryByText(said)).toBeNull();
});

test('turning the reminder off when the phone fails to cancel says so, and cancels once the app comes back', async () => {
  const comeBack = appState();
  note('due', at(-1, 9));
  await turnOn();
  await waitFor(() => expect(reminders()).toEqual(allNotes));
  notifications.cancelFails = true;

  await fireEvent.press(reminderSwitch());

  expect(
    await screen.findByText('Memory Lab couldn’t cancel this phone’s reminders yet. It will try again when you next open the app.'),
  ).toBeVisible();
  expect(reminderSwitch()).not.toBeChecked();
  notifications.cancelFails = false;
  await comeBack();
  await waitFor(() => expect(reminders()).toEqual([]));
  expect(screen.queryByText(/couldn’t cancel/)).toBeNull();
});

test.each([
  [
    'the next launch',
    async () => {
      await screen.unmount();
      await renderRouter('./src/app', { initialUrl: '/' });
    },
  ],
  ['coming back to the app', async (comeBack: () => Promise<void>) => comeBack()],
])('reminders the phone fails to cancel on sign-out are cancelled on %s', async (_, retry) => {
  const comeBack = appState();
  acceptIdToken('stored-id-token');
  network.server = contentServer();
  note('due', at(-1, 9));
  await turnOn();
  await waitFor(() => expect(reminders()).toEqual(allNotes));
  notifications.cancelFails = true;

  await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));
  expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeVisible();
  notifications.cancelFails = false;
  await retry(comeBack);

  await waitFor(() => expect(reminders()).toEqual([]));
});

test('tapping a reminder opens Revise', async () => {
  note('due', at(-1, 9));
  await turnOn();
  await waitFor(() => expect(reminders()).toEqual(allNotes));

  await act(async () => notifications.tap(notifications.scheduled[0]));

  expect(screen).toHavePathname('/revise');
  expect(screen.getByRole('header', { name: 'What to revise?' })).toBeVisible();
});

test('a reminder tapped while the app was closed opens it on Revise', async () => {
  note('due', at(-1, 9));
  await turnOn();
  await waitFor(() => expect(reminders()).toEqual(allNotes));
  const [reminder] = notifications.scheduled;
  await screen.unmount();

  notifications.launchFrom(reminder);
  await renderRouter('./src/app', { initialUrl: '/' });

  expect(await screen.findByRole('header', { name: 'What to revise?' })).toBeVisible();
  expect(screen).toHavePathname('/revise');
});

test.each([
  ['tomorrow evening', at(1, 21), 'Nothing is due right now. We’ll remind you at 8:00 am tomorrow.'],
  ['on Thursday after the reminder', at(3, 9), 'Nothing is due right now. We’ll remind you at 8:00 am on Thursday.'],
  ['next month', at(30, 7), 'Nothing is due right now.'],
])('with a note due %s, All caught up says when the reminder comes', async (_, due, said) => {
  note('later', due);
  await turnOn();
  await waitFor(() => expect(reminderSwitch()).toBeChecked());

  await fireEvent.press(screen.getByRole('tab', { name: 'Revise' }));

  expect(await screen.findByText(said)).toBeVisible();
});

test('All caught up promises no reminder while reminders are off', async () => {
  note('tomorrow', at(1, 7));
  await openProfile();

  await fireEvent.press(screen.getByRole('tab', { name: 'Revise' }));

  expect(screen.getByRole('header', { name: 'All caught up' })).toBeVisible();
  expect(screen.getByText('Nothing is due right now.')).toBeVisible();
});
