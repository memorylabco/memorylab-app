import type { ContentDocument } from './contentDocument';

export const reviewDayType = 'reviewDay';

export type ReviewDay = Pick<ContentDocument, 'id' | 'userId' | 'contentType'> & { date: string };

export function localDate(time: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${time.getFullYear()}-${pad(time.getMonth() + 1)}-${pad(time.getDate())}`;
}

/**
 * The document that records a review on the local calendar day `time` falls on.
 * Its id comes from the user and the date alone, so every device saves the same one.
 */
export function reviewDay(userId: string, time: Date): ReviewDay {
  const date = localDate(time);
  return { id: `${reviewDayType}-${userId}-${date}`, userId, contentType: reviewDayType, date };
}

function daysFrom(time: Date, offset: number): Date {
  return new Date(time.getFullYear(), time.getMonth(), time.getDate() + offset);
}

/** Consecutive days with a review, ending today, or ending yesterday when today has none yet. */
export function reviewStreak(dates: Iterable<string>, now: Date): number {
  const reviewed = new Set(dates);
  let offset = reviewed.has(localDate(now)) ? 0 : -1;
  let streak = 0;
  while (reviewed.has(localDate(daysFrom(now, offset)))) {
    streak += 1;
    offset -= 1;
  }
  return streak;
}

export type WeekDay = { date: string; reviewed: boolean; today: boolean };

/** Monday to Sunday of the week `now` falls in. */
export function reviewWeek(dates: Iterable<string>, now: Date): WeekDay[] {
  const reviewed = new Set(dates);
  const sinceMonday = (now.getDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, i) => {
    const date = localDate(daysFrom(now, i - sinceMonday));
    return { date, reviewed: reviewed.has(date), today: i === sinceMonday };
  });
}
