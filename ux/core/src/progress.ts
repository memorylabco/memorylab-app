import type { ContentDocument } from './contentDocument';
import { localDays, months, weekdays } from './days';
import { localDate, reviewWeek } from './reviewDays';
import { reviewsPerDay, type SavedReview } from './reviewLog';

export type NoteProgress = Partial<Pick<ContentDocument, 'createdAt' | 'reviewData'>>;

export type RevisionDay = { name: string; count: number; today: boolean; future: boolean };
export type RevisionWeek = { range: string; captured: number; revised: number; days: RevisionDay[] };

function rangeOf(first: string, last: string) {
  const [monday, sunday] = [first, last].map((date) => new Date(`${date}T00:00:00`)) as [Date, Date];
  const end = `${sunday.getDate()} ${months[sunday.getMonth()]}`;
  return monday.getMonth() === sunday.getMonth()
    ? `${monday.getDate()}–${end}`
    : `${monday.getDate()} ${months[monday.getMonth()]} – ${end}`;
}

/** What was captured and revised, Monday to Sunday of the week `now` falls in. */
export function revisionWeek(reviews: Iterable<SavedReview>, notes: NoteProgress[], now: Date): RevisionWeek {
  const week = reviewWeek([], now);
  const [first, last] = [week[0]!.date, week[6]!.date];
  const today = localDate(now);
  const perDay = reviewsPerDay(reviews);
  const days = week.map((day, i) => ({
    name: weekdays[(i + 1) % 7]!,
    count: perDay.get(day.date) ?? 0,
    today: day.today,
    future: day.date > today,
  }));
  const captured = notes.filter(({ createdAt }) => {
    if (typeof createdAt !== 'number') return false;
    const date = localDate(new Date(createdAt));
    return date >= first && date <= last;
  }).length;
  const revised = days.reduce((sum, day) => sum + (day.future ? 0 : day.count), 0);
  return { range: rangeOf(first, last), captured, revised, days };
}

const matureDays = 21;

/** How firmly a note has settled, least first. */
export const settledStages = [
  { key: 'new', name: 'New', detail: 'Not revised yet' },
  { key: 'learning', name: 'Learning', detail: 'Revised once or twice' },
  { key: 'young', name: 'Young', detail: 'Next review within 3 weeks' },
  { key: 'mature', name: 'Mature', detail: 'Next review 3 weeks or more away' },
] as const;

export type SettledStage = (typeof settledStages)[number]['key'];
export type SettledCounts = Record<SettledStage, number>;

function stageOf({ reviewData }: NoteProgress, now: Date): SettledStage {
  const revisions = typeof reviewData?.repetitions === 'number' ? reviewData.repetitions : 0;
  if (revisions < 1) return 'new';
  if (revisions <= 2) return 'learning';
  const next = typeof reviewData.nextReviewDate === 'string' ? new Date(reviewData.nextReviewDate) : undefined;
  return next && localDays(now, next) >= matureDays ? 'mature' : 'young';
}

export function settledCounts(notes: NoteProgress[], now: Date): SettledCounts {
  const counts: SettledCounts = { new: 0, learning: 0, young: 0, mature: 0 };
  for (const note of notes) counts[stageOf(note, now)] += 1;
  return counts;
}
