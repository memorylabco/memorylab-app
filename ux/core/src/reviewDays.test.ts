import { describe, it, expect } from 'vitest';
import { reviewDay, reviewStreak, reviewWeek } from './reviewDays';

// Months count from 0, so 10 is November.
const at = (day: number, hours = 9, month = 10) => new Date(2026, month, day, hours, 0);

describe('reviewDay', () => {
  it('is one document per user and local calendar day, whatever the time of day', () => {
    const early = reviewDay('uid-1', new Date(2026, 10, 17, 0, 30));
    const late = reviewDay('uid-1', new Date(2026, 10, 17, 23, 59));

    expect(early).toEqual({ id: 'reviewDay-uid-1-2026-11-17', userId: 'uid-1', contentType: 'reviewDay', date: '2026-11-17' });
    expect(late).toEqual(early);
    expect(reviewDay('uid-2', new Date(2026, 10, 17, 9, 0)).id).not.toBe(early.id);
  });

  it('starts a new day at local midnight', () => {
    expect(reviewDay('uid-1', new Date(2026, 10, 17, 23, 59)).date).toBe('2026-11-17');
    expect(reviewDay('uid-1', new Date(2026, 10, 18, 0, 0)).date).toBe('2026-11-18');
  });
});

describe('reviewStreak', () => {
  it('is zero with no review days', () => {
    expect(reviewStreak([], at(17))).toBe(0);
  });

  it('counts back from today when today has a review', () => {
    expect(reviewStreak(['2026-11-15', '2026-11-16', '2026-11-17'], at(17))).toBe(3);
  });

  it('counts back from yesterday when today has no review yet', () => {
    expect(reviewStreak(['2026-11-14', '2026-11-15', '2026-11-16'], at(17))).toBe(3);
  });

  it('is zero when the last review was before yesterday', () => {
    expect(reviewStreak(['2026-11-14', '2026-11-15'], at(17))).toBe(0);
  });

  it('stops at the first day without a review', () => {
    expect(reviewStreak(['2026-11-12', '2026-11-13', '2026-11-15', '2026-11-16', '2026-11-17'], at(17))).toBe(3);
  });

  it('counts across the end of a month', () => {
    expect(reviewStreak(['2026-02-27', '2026-02-28', '2026-03-01'], at(1, 9, 2))).toBe(3);
  });

  it('counts a day saved twice once', () => {
    expect(reviewStreak(['2026-11-16', '2026-11-17', '2026-11-17'], at(17))).toBe(2);
  });
});

describe('reviewWeek', () => {
  it('runs Monday to Sunday of the week today falls in, marking today and the days with a review', () => {
    const week = reviewWeek(['2026-11-15', '2026-11-16', '2026-11-18'], at(17));

    expect(week).toEqual([
      { date: '2026-11-16', reviewed: true, today: false },
      { date: '2026-11-17', reviewed: false, today: true },
      { date: '2026-11-18', reviewed: true, today: false },
      { date: '2026-11-19', reviewed: false, today: false },
      { date: '2026-11-20', reviewed: false, today: false },
      { date: '2026-11-21', reviewed: false, today: false },
      { date: '2026-11-22', reviewed: false, today: false },
    ]);
  });

  it('ends on a Sunday that is today', () => {
    const week = reviewWeek([], at(22));

    expect(week.map((day) => day.date)).toEqual([
      '2026-11-16',
      '2026-11-17',
      '2026-11-18',
      '2026-11-19',
      '2026-11-20',
      '2026-11-21',
      '2026-11-22',
    ]);
    expect(week[6].today).toBe(true);
  });

  it('starts on a Monday that is today', () => {
    expect(reviewWeek([], at(16))[0]).toEqual({ date: '2026-11-16', reviewed: false, today: true });
  });
});
