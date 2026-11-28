import { longestGaps, targetRecalls, type ContentDocument } from '@memorylab/core';

export type Choice = { value: string; label: string };

// A stored value Settings doesn't offer, such as one the phone saved, is still shown as chosen.
const withCurrent = (offered: number[], current: number) =>
  (offered.includes(current) ? offered : [...offered, current]).sort((a, b) => a - b);

const notes = (count: number) => (count > 0 ? String(count) : 'All due');

export const sessionLimitChoices = (current: number): Choice[] =>
  withCurrent([10, 20, 30], current).map((count) => ({ value: String(count), label: notes(count) }));

export const targetRecallChoices: Choice[] = targetRecalls.map((recall) => ({
  value: String(recall),
  label: `${Math.round(recall * 100)}%`,
}));

function longestGapName(days: number) {
  if (days === longestGaps[longestGaps.length - 1]) return 'No limit';
  const years = Math.round(days / 365);
  return `${years} ${years === 1 ? 'year' : 'years'}`;
}

export const longestGapChoices: Choice[] = longestGaps.map((days) => ({ value: String(days), label: longestGapName(days) }));

// The email reminder's fields are the ones v1's settings wrote and the content API's reminder job reads.
export type Reminder = { on: boolean; time: string };

const defaultTime = '08:00';
const offeredTimes = ['07:00', '08:00', '12:00', '18:00', '20:00'];

const pad = (n: number) => String(n).padStart(2, '0');
const hoursAndMinutes = (time: unknown) => {
  const match = typeof time === 'string' ? /^(\d{1,2}):(\d{2})/.exec(time) : null;
  return match ? { hour: Number(match[1]), minute: Number(match[2]) } : undefined;
};

// The content API's reminder job runs on the hour and compares only the UTC hour, so an email goes at a whole UTC hour.
function localTimeAt(utcHour: number, now: Date) {
  const at = new Date(now);
  at.setUTCHours(utcHour, 0, 0, 0);
  return `${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

/** The first whole UTC hour at or after a local time today. */
function utcHourFrom(time: string, now: Date) {
  const { hour, minute } = hoursAndMinutes(time)!;
  const at = new Date(now);
  at.setHours(hour, minute, 0, 0);
  return (at.getUTCHours() + (at.getUTCMinutes() > 0 ? 1 : 0)) % 24;
}

/**
 * The reminder as this device sees it. The time is when the email reaches this device, from the UTC hour the content
 * API sends it at, so a time set in another time zone shows as this device's.
 */
export function reminderOf(settings: ContentDocument | undefined, now = new Date()): Reminder {
  const on = settings?.reminderEnabled === true;
  const utc = hoursAndMinutes(settings?.reminderUtcTime);
  if (utc) return { on, time: localTimeAt(utc.hour, now) };
  const local = hoursAndMinutes(settings?.reminderTime);
  return { on, time: localTimeAt(utcHourFrom(local ? `${local.hour}:${pad(local.minute)}` : defaultTime, now), now) };
}

/** The fields that send the reminder at a local time on this device, by its offset from UTC on that day. */
export function reminderAt(time: string, now = new Date()) {
  const hour = utcHourFrom(time, now);
  return {
    reminderTime: localTimeAt(hour, now),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    reminderUtcTime: `${pad(hour)}:00:00`,
  };
}

const timeLabel = (time: string) => {
  const { hour, minute } = hoursAndMinutes(time)!;
  return `${hour % 12 || 12}:${pad(minute)} ${hour < 12 ? 'am' : 'pm'}`;
};

/** The canvas's times, each moved to the next hour the email can be sent at in this device's time zone. */
export function reminderTimeChoices(current: string, now = new Date()): Choice[] {
  const offered = offeredTimes.map((time) => localTimeAt(utcHourFrom(time, now), now));
  return [...new Set([...offered, current])].sort().map((time) => ({ value: time, label: timeLabel(time) }));
}
