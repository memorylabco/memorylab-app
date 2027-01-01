import { localDays, shortDate } from '@memorylab/core';

const hourMs = 3_600_000;
const minuteMs = 60_000;
const weeksAsWeeks = 5;

/** How long before `now` the time was, in words: "2 min ago", "Yesterday", and the date once it is weeks ago. */
export function timeAgo(at: number, now: Date) {
  const time = new Date(at);
  const ago = now.getTime() - at;
  const days = localDays(time, now);
  if (ago < minuteMs) return 'Just now';
  if (ago < hourMs) return `${Math.floor(ago / minuteMs)} min ago`;
  if (days <= 0) return `${Math.floor(ago / hourMs)} h ago`;
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < weeksAsWeeks) return weeks === 1 ? '1 week ago' : `${weeks} weeks ago`;
  return shortDate(time, now);
}
