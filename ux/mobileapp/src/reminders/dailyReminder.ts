import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { notes } from '@/revise/revision';
import { dueNotes, type Database } from '@memorylab/storage';
import { appDatabase } from '@/storage/appDatabase';
import { onContentChanged, useUserId } from '@/storage/useContent';

// Notifications are allowed per phone, so the reminder is kept on the phone, not synced.
const key = 'dailyReminder';

export type ReminderTime = { hour: number; minute: number };
export type DailyReminder = ReminderTime & { on: boolean };

export const defaultReminder: DailyReminder = { on: false, hour: 8, minute: 0 };

const comingDays = 7;
const channelId = 'daily-reminder';
const revise = '/revise';

async function readReminder(): Promise<DailyReminder> {
  const stored = await SecureStore.getItemAsync(key);
  return stored ? { ...defaultReminder, ...JSON.parse(stored) } : defaultReminder;
}

/** Whether someone has set the reminder on this phone, on or off, rather than it holding the default. */
export async function reminderSet(): Promise<boolean> {
  return (await SecureStore.getItemAsync(key)) !== null;
}

const allows = (settings: Notifications.NotificationPermissionsStatus) =>
  settings.granted || settings.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;

const notificationsAllowed = async () => allows(await Notifications.getPermissionsAsync());

// Android shows a notification only in a channel, and asks for permission only once the app has one.
async function createChannel() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(channelId, {
    name: 'Daily reminder',
    importance: Notifications.AndroidImportance.DEFAULT,
  });
}

export type Reminder = { at: Date; due: number };

/** Skips each of the coming days with no notes due by the reminder's time. */
export function comingReminders(db: Database, userId: string, time: ReminderTime, now = new Date()): Reminder[] {
  const day = (offset: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, time.hour, time.minute);
  const first = day(0) > now ? 0 : 1;
  const reminders: Reminder[] = [];
  for (let offset = first; offset < first + comingDays; offset++) {
    const at = day(offset);
    const due = dueNotes(db, userId, at).length;
    if (due > 0) reminders.push({ at, due });
  }
  return reminders;
}

type Known = { reminder?: DailyReminder | null; allowed?: boolean; failed?: boolean };

const listeners = new Set<(known: Known) => void>();

const tell = (known: Known) => {
  for (const listener of listeners) listener(known);
};

let signedInUser: string | undefined;
// What the phone was last asked to show, or undefined when that isn't known.
let scheduled: string | undefined;
// Whether the phone refused the last change to its reminders.
let failed = false;
let running: Promise<void> | undefined;
let again = false;

const settle = (refused: boolean) => {
  if (failed === refused) return;
  failed = refused;
  tell({ failed });
};

async function schedule() {
  let reminders: Reminder[] = [];
  const userId = signedInUser;
  if (userId) {
    // A setting the phone can't read leaves its reminders as they are, and counts as a refused change.
    const reminder = await readReminder();
    if (reminder.on && (await notificationsAllowed())) reminders = comingReminders(appDatabase(), userId, reminder);
  }
  const plan = JSON.stringify(reminders);
  if (plan !== scheduled) {
    scheduled = undefined;
    try {
      await Notifications.cancelAllScheduledNotificationsAsync();
      if (reminders.length) await createChannel();
      for (const { at, due } of reminders) {
        await Notifications.scheduleNotificationAsync({
          content: { body: `${notes(due)} ${due === 1 ? 'is' : 'are'} due for revision.`, data: { url: revise }, sound: 'default' },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId },
        });
      }
    } catch {
      settle(true);
      return;
    }
    scheduled = plan;
  }
  settle(false);
}

function reschedule() {
  if (running) {
    again = true;
    return;
  }
  running = (async () => {
    do {
      again = false;
      // A failed update leaves the plan unknown, so the next one starts again.
      await schedule().catch(() => settle(true));
    } while (again);
  })().finally(() => {
    running = undefined;
  });
}

let writes = 0;

export async function saveReminder(reminder: DailyReminder): Promise<void> {
  writes += 1;
  // Kept to this phone, so an iPhone restored from its backup doesn't inherit a reminder it never offered.
  await SecureStore.setItemAsync(key, JSON.stringify(reminder), { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  tell({ reminder });
  reschedule();
}

/** Resolves false, leaving the reminder off, when the phone doesn't allow notifications. */
export async function turnReminderOn(reminder: DailyReminder): Promise<boolean> {
  await createChannel();
  const allowed = allows(await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true } }));
  tell({ allowed });
  if (allowed) await saveReminder({ ...reminder, on: true });
  return allowed;
}

/**
 * The reminder is undefined while it is read, and null if the phone couldn't read it.
 * `failed` means the phone's reminders don't match it, because the phone refused the last change.
 */
export function useDailyReminder(): Known {
  const [known, setKnown] = useState<Known>(() => ({ failed }));
  useEffect(() => {
    const listener = (next: Known) => setKnown((current) => ({ ...current, ...next }));
    listeners.add(listener);
    const read = () => {
      const writesBefore = writes;
      readReminder().then(
        (reminder) => {
          // A read that began before a change was written would show the old reminder.
          if (writes === writesBefore) listener({ reminder });
        },
        () => setKnown((current) => ({ ...current, reminder: current.reminder ?? null })),
      );
      notificationsAllowed().then(
        (allowed) => listener({ allowed }),
        () => listener({ allowed: false }),
      );
    };
    read();
    // Notifications may have been allowed or blocked in Settings meanwhile.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') read();
    });
    return () => {
      listeners.delete(listener);
      subscription.remove();
    };
  }, []);
  return known;
}

/** Keeps the signed-in user's reminders scheduled, cancels them when no one is, and opens Revise from a tapped one. */
export function DailyReminders() {
  const userId = useUserId();

  useEffect(() => {
    signedInUser = userId || undefined;
    // The phone may hold reminders from before this launch, or for the account signed in before.
    scheduled = undefined;
    reschedule();
  }, [userId]);

  // Signed out too, so a cancel the phone refused is tried again.
  useEffect(() => {
    const stopWatching = onContentChanged(reschedule);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') reschedule();
    });
    return () => {
      stopWatching();
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (!userId) return;
    const open = (response: Notifications.NotificationResponse | null) => {
      if (response?.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
      if (response.notification.request.content.data?.url !== revise) return;
      // The tap that launched the app stays the last one until cleared.
      Notifications.clearLastNotificationResponse();
      router.navigate(revise);
    };
    open(Notifications.getLastNotificationResponse());
    const subscription = Notifications.addNotificationResponseReceivedListener(open);
    return () => subscription.remove();
  }, [userId]);

  return null;
}

/** Shows a reminder's time as Profile does, such as "8:00 am". */
export function formatReminderTime({ hour, minute }: ReminderTime): string {
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'am' : 'pm'}`;
}

const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Says when a reminder comes, such as "at 8:00 am tomorrow". */
export function whenReminded(at: Date, now = new Date()): string {
  const midnight = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const days = Math.round((midnight(at) - midnight(now)) / (24 * 60 * 60 * 1000));
  const time = formatReminderTime({ hour: at.getHours(), minute: at.getMinutes() });
  return `at ${time} ${days === 0 ? 'today' : days === 1 ? 'tomorrow' : `on ${weekdays[at.getDay()]}`}`;
}
