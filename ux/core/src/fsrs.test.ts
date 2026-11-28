import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEmptyCard, fsrs, Rating } from 'ts-fsrs';
import { calculateReviewData, initializeReviewData, type ReviewData } from './asrs';
import { localDate } from './reviewDays';
import {
  longestGaps,
  rateNote,
  ratingGaps,
  reviewRatings,
  schedulingSettings,
  targetRecalls,
  type SchedulingSettings,
  type StoredReviewData,
} from './fsrs';

const defaults: SchedulingSettings = { targetRecall: 0.9, longestGapDays: 365, forgotButton: false };

// Local wall-clock time, in the zone vitest.config.ts pins.
function at(day: string, time = '12:00'): Date {
  const [y, m, d] = day.split('-').map(Number);
  const [h, min] = time.split(':').map(Number);
  return new Date(y, m - 1, d, h, min);
}

const dayOf = (time: Date | string) => localDate(new Date(time));

function daysBetween(from: Date | string, to: Date | string): number {
  const utcDay = (t: Date) => Date.UTC(t.getFullYear(), t.getMonth(), t.getDate());
  return Math.round((utcDay(new Date(to)) - utcDay(new Date(from))) / 86_400_000);
}

function addDays(time: Date, days: number): Date {
  return new Date(time.getFullYear(), time.getMonth(), time.getDate() + days, time.getHours(), time.getMinutes());
}

function asrsNote(interval: number, easeFactor: number, lastReview: Date): ReviewData {
  return {
    easeFactor,
    interval,
    repetitions: 3,
    lastReviewDate: lastReview.toISOString(),
    nextReviewDate: addDays(lastReview, interval).toISOString(),
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: lastReview.toISOString(),
  };
}

const today = '2026-11-28';

function dueToday(interval: number, easeFactor = 2.5): ReviewData {
  return asrsNote(interval, easeFactor, addDays(at(today), -interval));
}

afterEach(() => {
  vi.useRealTimers();
});

describe('days', () => {
  const notes: [string, StoredReviewData | undefined][] = [
    ['a note never reviewed', undefined],
    ['a note reviewed under ASRS', dueToday(10)],
    ['a note rated with FSRS', rateNote(undefined, 'Easy', defaults, at('2026-11-25'))],
  ];

  it.each(notes)('brings %s back on a later day than the one it is rated on', (_, note) => {
    for (const time of ['00:00', '00:30', '12:00', '23:30', '23:59']) {
      const now = at(today, time);
      for (const rating of reviewRatings) {
        const next = rateNote(note, rating, defaults, now).nextReviewDate;
        expect(dayOf(next) > today, `${rating} at ${time} is due ${next}`).toBe(true);
      }
    }
  });

  it('brings a note forgotten at 23:30 back at 23:30 the next day, not after midnight', () => {
    const next = new Date(rateNote(undefined, 'Forgot', defaults, at(today, '23:30')).nextReviewDate);

    expect(dayOf(next)).toBe('2026-11-29');
    expect([next.getHours(), next.getMinutes()]).toEqual([23, 30]);
  });

  it('keeps the time of day across a change of clocks', () => {
    // Sydney's clocks go back an hour at 03:00 that day, so it lasts 25 hours.
    const next = new Date(rateNote(undefined, 'Forgot', defaults, at('2027-04-04', '00:30')).nextReviewDate);

    expect(dayOf(next)).toBe('2027-04-05');
    expect([next.getHours(), next.getMinutes()]).toEqual([0, 30]);
  });

  it('counts a rating at 00:30 as a day after one at 23:30 the night before', () => {
    const note = rateNote(undefined, 'Easy', defaults, at('2026-11-27', '23:30'));

    const justAfterMidnight = ratingGaps(note, defaults, at(today, '00:30'));

    expect(justAfterMidnight).toEqual(ratingGaps(note, defaults, at(today, '18:00')));
    expect(justAfterMidnight).not.toEqual(ratingGaps(note, defaults, at('2026-11-27', '23:45')));
  });

  it.each(notes)('gives %s the gap in days that each rating then writes', (_, note) => {
    const now = at(today, '23:30');
    const gaps = ratingGaps(note, defaults, now);
    for (const rating of reviewRatings) {
      const written = rateNote(note, rating, defaults, now);
      expect(written.interval).toBe(gaps[rating]);
      expect(daysBetween(now, written.nextReviewDate)).toBe(gaps[rating]);
    }
  });

  it('writes the due date and review time as ISO times in UTC, as ASRS does', () => {
    const now = at(today, '00:30');
    const written = rateNote(dueToday(10), 'Hard', defaults, now);

    expect(written.nextReviewDate).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    expect(written.lastReviewDate).toBe(now.toISOString());
  });
});

describe('ratings', () => {
  // ts-fsrs's older scheduler, on FSRS-6's default weights, as a second opinion.
  const oracle = fsrs({ enable_short_term: false, request_retention: 0.9, maximum_interval: 365 });

  it('rates Forgot, Hard and Easy as FSRS Again, Hard and Good', () => {
    const first = at(today);
    const second = at('2026-12-01');
    const card = createEmptyCard(first);
    const newPreview = oracle.repeat(card, first);
    const reviewPreview = oracle.repeat(oracle.next(card, first, Rating.Good).card, second);

    expect(ratingGaps(undefined, defaults, first)).toEqual({
      Forgot: newPreview[Rating.Again].card.scheduled_days,
      Hard: newPreview[Rating.Hard].card.scheduled_days,
      Easy: newPreview[Rating.Good].card.scheduled_days,
    });
    const gaps = ratingGaps(rateNote(undefined, 'Easy', defaults, first), defaults, second);
    expect([gaps.Hard, gaps.Easy]).toEqual([
      reviewPreview[Rating.Hard].card.scheduled_days,
      reviewPreview[Rating.Good].card.scheduled_days,
    ]);
  });

  it('brings a forgotten note back the next day, however well it was known', () => {
    for (const interval of [1, 30, 300]) {
      const written = rateNote(dueToday(interval), 'Forgot', defaults, at(today));

      expect(written.interval).toBe(1);
      expect(dayOf(written.nextReviewDate)).toBe('2026-11-29');
    }
  });

  it('reschedules a note that is not due from the day it is rated', () => {
    const note = rateNote(dueToday(10), 'Easy', defaults, at(today));
    const early = at('2026-12-01');

    const written = rateNote(note, 'Easy', defaults, early);

    expect(daysBetween(early, written.nextReviewDate)).toBe(ratingGaps(note, defaults, early).Easy);
    expect(written.nextReviewDate).not.toBe(note.nextReviewDate);
  });
});

describe('what a rating writes', () => {
  it('keeps FSRS state that still schedules after a trip through JSON', () => {
    const note = rateNote(dueToday(10), 'Hard', defaults, at(today));
    const synced = JSON.parse(JSON.stringify(note));
    const later = addDays(at(today), note.interval);

    expect(rateNote(synced, 'Easy', defaults, later)).toEqual(rateNote(note, 'Easy', defaults, later));
  });

  it("leaves ASRS fields that an app without FSRS schedules on from FSRS's gap", () => {
    const note = rateNote(undefined, 'Easy', defaults, at(today));
    const now = addDays(at(today), note.interval);
    const written = rateNote(note, 'Easy', defaults, now);
    vi.useFakeTimers();
    vi.setSystemTime(addDays(now, written.interval));

    expect(written.repetitions).toBe(note.repetitions! + 1);
    expect(calculateReviewData(written, 'Hard', 1).interval).toBe(written.interval);
    expect(calculateReviewData(written, 'Easy').interval).toBeGreaterThan(written.interval);
  });
});

describe('notes from ASRS', () => {
  it('gives a note with a longer interval a higher stability and longer gaps', () => {
    const written = [2, 5, 10, 30, 100, 300].map((interval) => {
      const note = dueToday(interval);
      return { gaps: ratingGaps(note, defaults, at(today)), fsrs: rateNote(note, 'Hard', defaults, at(today)).fsrs };
    });

    for (let i = 1; i < written.length; i++) {
      expect(written[i].fsrs.stability).toBeGreaterThan(written[i - 1].fsrs.stability);
      expect(written[i].gaps.Hard).toBeGreaterThanOrEqual(written[i - 1].gaps.Hard);
      expect(written[i].gaps.Easy).toBeGreaterThanOrEqual(written[i - 1].gaps.Easy);
    }
    expect(written.at(-1)!.gaps.Easy).toBeGreaterThan(written[0].gaps.Easy);
  });

  it('gives a note with a lower ease a higher difficulty and shorter gaps', () => {
    const written = [2.5, 2.2, 1.9, 1.6, 1.3].map((ease) => {
      const note = dueToday(10, ease);
      return { gaps: ratingGaps(note, defaults, at(today)), fsrs: rateNote(note, 'Easy', defaults, at(today)).fsrs };
    });

    for (let i = 1; i < written.length; i++) {
      expect(written[i].fsrs.difficulty).toBeGreaterThan(written[i - 1].fsrs.difficulty);
      expect(written[i].gaps.Hard).toBeLessThanOrEqual(written[i - 1].gaps.Hard);
      expect(written[i].gaps.Easy).toBeLessThanOrEqual(written[i - 1].gaps.Easy);
    }
    expect(written.at(-1)!.gaps.Easy).toBeLessThan(written[0].gaps.Easy);
  });

  it.each([2.5, 1.9, 1.3])(
    'gives a note at ease %s moved from a 10-day interval more than 10 days from Hard, and more again from Easy',
    (ease) => {
      const gaps = ratingGaps(dueToday(10, ease), defaults, at(today));

      expect(gaps.Hard).toBeGreaterThan(10);
      expect(gaps.Easy).toBeGreaterThan(gaps.Hard);
    },
  );

  it('starts a note never reviewed as new', () => {
    const now = at(today);
    const unreviewed = initializeReviewData();

    expect(ratingGaps(unreviewed, defaults, now)).toEqual(ratingGaps(undefined, defaults, now));
    expect(rateNote(unreviewed, 'Easy', defaults, now).fsrs).toEqual(rateNote(undefined, 'Easy', defaults, now).fsrs);
    expect(rateNote({}, 'Easy', defaults, now).fsrs).toEqual(rateNote(undefined, 'Easy', defaults, now).fsrs);
  });

  it('starts again from the ASRS fields when an app without FSRS reviewed the note last', () => {
    const rated = rateNote(dueToday(10), 'Easy', defaults, at(today));
    vi.useFakeTimers();
    vi.setSystemTime(addDays(at(today), 3));
    const byOldApp = calculateReviewData(rated, 'Hard', 0.5);
    vi.useRealTimers();
    const { fsrs: _, ...asrsReview } = byOldApp as typeof rated;
    const now = addDays(at(today), 8);

    expect(byOldApp).toHaveProperty('fsrs', rated.fsrs);
    expect(ratingGaps(byOldApp, defaults, now)).toEqual(ratingGaps(asrsReview, defaults, now));
    expect(rateNote(byOldApp, 'Hard', defaults, now)).toEqual(rateNote(asrsReview, 'Hard', defaults, now));
  });

  it('schedules from the FSRS state when the ASRS fields are no newer', () => {
    const rated = rateNote(dueToday(10), 'Easy', defaults, at(today));
    const now = addDays(at(today), rated.interval);
    const changedAsrsFields = { ...rated, interval: 300, easeFactor: 1.3 };

    expect(ratingGaps(changedAsrsFields, defaults, now)).toEqual(ratingGaps(rated, defaults, now));
  });
});

describe('settings', () => {
  it('defaults missing settings to 90% recall, a gap of at most a year and no Forgot button', () => {
    expect(schedulingSettings(undefined)).toEqual(defaults);
    expect(schedulingSettings(null)).toEqual(defaults);
    expect(schedulingSettings({ revisionNotesCount: 10, hardIntervalMultiplier: 0.5 })).toEqual(defaults);
  });

  it('keeps each allowed value', () => {
    for (const targetRecall of targetRecalls) {
      expect(schedulingSettings({ targetRecall }).targetRecall).toBe(targetRecall);
    }
    for (const longestGapDays of longestGaps) {
      expect(schedulingSettings({ longestGapDays }).longestGapDays).toBe(longestGapDays);
    }
    expect(schedulingSettings({ forgotButton: true }).forgotButton).toBe(true);
  });

  it('treats a value outside the allowed ones as missing', () => {
    for (const targetRecall of [0.7, 0.9000001, 1, '0.9', null, Number.NaN]) {
      expect(schedulingSettings({ targetRecall }).targetRecall).toBe(defaults.targetRecall);
    }
    for (const longestGapDays of [0, 100, 366, -365, 40000, '365', null]) {
      expect(schedulingSettings({ longestGapDays }).longestGapDays).toBe(defaults.longestGapDays);
    }
    for (const forgotButton of ['true', 1, null]) {
      expect(schedulingSettings({ forgotButton }).forgotButton).toBe(false);
    }
  });

  it('gives longer gaps at a lower target recall', () => {
    const note = dueToday(30);
    const gapsAt = (targetRecall: number) => ratingGaps(note, { ...defaults, targetRecall }, at(today));

    expect(gapsAt(0.8).Easy).toBeGreaterThan(gapsAt(0.95).Easy);
    expect(gapsAt(0.8).Hard).toBeGreaterThan(gapsAt(0.95).Hard);
  });

  it('gives no gap longer than the longest gap', () => {
    const noLimit = { ...defaults, longestGapDays: 36500 };
    let note: StoredReviewData = dueToday(300);
    let now = at(today);
    for (let i = 0; i < 10 && ratingGaps(note, noLimit, now).Hard <= 1095; i++) {
      note = rateNote(note, 'Easy', noLimit, now);
      now = addDays(now, note.interval!);
    }
    expect(ratingGaps(note, noLimit, now).Hard).toBeGreaterThan(1095);

    for (const longestGapDays of [365, 730, 1095]) {
      const settings = { ...defaults, longestGapDays };
      const gaps = ratingGaps(note, settings, now);
      expect(Math.max(gaps.Forgot, gaps.Hard, gaps.Easy)).toBeLessThanOrEqual(longestGapDays);
      const written = rateNote(note, 'Easy', settings, now);
      expect(daysBetween(now, written.nextReviewDate)).toBeLessThanOrEqual(longestGapDays);
    }
  });
});
