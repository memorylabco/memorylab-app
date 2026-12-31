import { longestGaps, noSessionLimit, targetRecalls, type ContentDocument } from '@memorylab/core';

export type Choice = { value: string; label: string };

const offeredLimits = [10, 20, 30];

/** All due comes last. A number Settings doesn't offer, such as one the phone saved, is still shown as chosen. */
export function sessionLimitChoices(current: number): Choice[] {
  const limits = current === noSessionLimit ? offeredLimits : [...new Set([...offeredLimits, current])].sort((a, b) => a - b);
  return [
    ...limits.map((limit) => ({ value: String(limit), label: String(limit) })),
    { value: String(noSessionLimit), label: 'All due' },
  ];
}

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

/** The local time as the content API reads it, as `H:mm` or `H:mm:ss`. */
const localTimeOf = (time: unknown) => {
  const match = typeof time === 'string' ? /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(time) : null;
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59 || Number(match[3] ?? 0) > 59) return undefined;
  return { hour: Number(match[1]), minute: Number(match[2]) };
};

/** A zone's offset from UTC in minutes at an instant, or undefined for a zone this browser doesn't know. */
function offsetIn(zone: string, at: number) {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
    }).formatToParts(at);
  } catch {
    return undefined;
  }
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)!.value);
  const wall = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'));
  return (wall - Math.floor(at / 60_000) * 60_000) / 60_000;
}

/** The instant the content API sends a reminder at a local time in a zone, on that zone's day at `now`. */
function sentAt(time: { hour: number; minute: number }, zone: string, now: Date) {
  const offsetNow = offsetIn(zone, now.getTime());
  if (offsetNow === undefined) return undefined;
  const today = new Date(now.getTime() + offsetNow * 60_000);
  const wall = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate(), time.hour, time.minute);
  const day = 24 * 60 * 60_000;
  const offsets = [...new Set([offsetIn(zone, wall - day)!, offsetIn(zone, wall + day)!])];
  const valid = offsets.filter((offset) => offsetIn(zone, wall - offset * 60_000) === offset);
  // Like the content API, a time a change skips or repeats is read at the standard offset, the smaller one.
  const offset = valid.length === 1 ? valid[0] : Math.min(...offsets);
  const sent = wall - offset * 60_000;
  return new Date(Math.floor(sent / 3_600_000) * 3_600_000);
}

/**
 * The reminder as this device sees it. The time is when the email reaches this device: the content API sends it in
 * the UTC hour holding the local time in its zone that day, or at the hour of the saved UTC time without them.
 */
export function reminderOf(settings: ContentDocument | undefined, now = new Date()): Reminder {
  const on = settings?.reminderEnabled === true;
  const local = localTimeOf(settings?.reminderTime);
  const sent = local && typeof settings?.timezone === 'string' ? sentAt(local, settings.timezone, now) : undefined;
  if (sent) return { on, time: `${pad(sent.getHours())}:${pad(sent.getMinutes())}` };
  const utc = hoursAndMinutes(settings?.reminderUtcTime);
  if (utc) return { on, time: localTimeAt(utc.hour, now) };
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
