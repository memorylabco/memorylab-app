import { describe, expect, it } from 'vitest';

import { revisionWeek, settledCounts } from './progress';
import type { SavedReview } from './reviewLog';

// Months count from 0, so 10 is November; 26 November 2026 is a Thursday.
const at = (day: number, hours = 9, minutes = 0, month = 10) => new Date(2026, month, day, hours, minutes);

const review = (noteId: string, date: string): SavedReview => ({
  id: `review-${noteId}-${date}`,
  userId: 'uid-1',
  contentType: 'review',
  noteId,
  date,
  rating: 'Easy',
  reviewedAt: `${date}T09:00:00.000Z`,
});

describe('revisionWeek', () => {
  it('counts the notes revised on each day from Monday, and marks today and the days to come', () => {
    const reviews = [
      review('a', '2026-11-22'),
      review('a', '2026-11-23'),
      review('b', '2026-11-23'),
      review('a', '2026-11-26'),
    ];

    const week = revisionWeek(reviews, [], at(26));

    expect(week.revised).toBe(3);
    expect(week.days.map(({ name, count }) => `${name} ${count}`)).toEqual([
      'Monday 2',
      'Tuesday 0',
      'Wednesday 0',
      'Thursday 1',
      'Friday 0',
      'Saturday 0',
      'Sunday 0',
    ]);
    expect(week.days.filter((day) => day.today).map((day) => day.name)).toEqual(['Thursday']);
    expect(week.days.filter((day) => day.future).map((day) => day.name)).toEqual(['Friday', 'Saturday', 'Sunday']);
  });

  it('counts the notes captured from the local start of Monday to the end of Sunday', () => {
    const made = [at(22, 23, 59), at(23, 0, 0), at(29, 23, 59), at(30, 0, 0)];

    expect(revisionWeek([], made.map((time) => ({ createdAt: time.getTime() })), at(26)).captured).toBe(2);
    expect(revisionWeek([], [{}], at(26)).captured).toBe(0);
  });

  it('writes its dates with the month once, or with both when it spans two', () => {
    expect(revisionWeek([], [], at(26)).range).toBe('23–29 Nov');
    expect(revisionWeek([], [], at(1, 9, 0, 11)).range).toBe('30 Nov – 6 Dec');
  });
});

describe('settledCounts', () => {
  const note = (repetitions: number, next?: Date) => ({ reviewData: { repetitions, nextReviewDate: next?.toISOString() } });

  it('puts each note in one stage, by its revisions and the local days to its next review', () => {
    const notes = [
      {},
      note(0, at(27)),
      note(1, at(27)),
      note(2, at(26, 9, 0, 11)),
      note(3, at(20)),
      note(3, at(16, 23, 59, 11)),
      // 20 days and 20 minutes from now, but 21 local days.
      note(3, at(17, 0, 10, 11)),
      note(7, at(18, 9, 0, 11)),
    ];

    expect(settledCounts(notes, at(26, 23, 50))).toEqual({ new: 2, learning: 2, young: 2, mature: 2 });
  });

  it('counts a note revised often but with no next review as young', () => {
    expect(settledCounts([note(5)], at(26))).toEqual({ new: 0, learning: 0, young: 1, mature: 0 });
  });
});
