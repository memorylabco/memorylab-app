import { defineScheduler, numericChrono, Rating, State, type Grade } from 'ts-fsrs';
import {
  schedulerDesiredRetentionMiddleware,
  schedulerLearningStepsMiddleware,
  schedulerMaximumIntervalMiddleware,
  schedulerMonotonicIntervalMiddleware,
  schedulerScheduledDaysMiddleware,
  schedulerStatsMiddleware,
} from 'ts-fsrs/middlewares';
import { FSRS6_DEFAULT_WEIGHTS, FSRS6Model } from 'ts-fsrs/models/fsrs-6';
import type { ReviewData } from './asrs';
import { localDate } from './reviewDays';
import type { ReviewRating } from './reviewRating';

export const reviewRatings: readonly ReviewRating[] = ['Forgot', 'Hard', 'Easy'];

export const targetRecalls = [0.8, 0.85, 0.9, 0.95] as const;

/** 36500 days is FSRS's ceiling, which the settings offer as no limit. */
export const longestGaps = [365, 730, 1095, 36500] as const;

export interface SchedulingSettings {
  targetRecall: number;
  longestGapDays: number;
  forgotButton: boolean;
}

/** ts-fsrs's card, and when it was last rated. */
export interface FsrsState {
  stability: number;
  difficulty: number;
  state: number;
  scheduleStatus: string;
  reps: number;
  lapses: number;
  scheduledDays: number;
  learningStep: number;
  lastReviewAt: string;
}

export type FsrsReviewData = ReviewData & { fsrs: FsrsState };

export type StoredReviewData = Partial<ReviewData> & { fsrs?: unknown };

const defaultSettings: SchedulingSettings = { targetRecall: 0.9, longestGapDays: 365, forgotButton: false };

/** Reads the settings document, taking the default for any field missing or off its allowed values. */
export function schedulingSettings(settings?: Record<string, unknown> | null): SchedulingSettings {
  const oneOf = (allowed: readonly number[], value: unknown, fallback: number) =>
    typeof value === 'number' && allowed.includes(value) ? value : fallback;
  return {
    targetRecall: oneOf(targetRecalls, settings?.targetRecall, defaultSettings.targetRecall),
    longestGapDays: oneOf(longestGaps, settings?.longestGapDays, defaultSettings.longestGapDays),
    forgotButton: settings?.forgotButton === true,
  };
}

// The numeric chrono takes `now` as the days since the last review, so every day ts-fsrs sees is a local one.
const definition = defineScheduler({ model: FSRS6Model, chrono: numericChrono }).use(
  schedulerDesiredRetentionMiddleware,
  schedulerStatsMiddleware,
  schedulerScheduledDaysMiddleware,
  schedulerLearningStepsMiddleware,
  schedulerMaximumIntervalMiddleware,
  schedulerMonotonicIntervalMiddleware,
);

type Scheduler = ReturnType<typeof definition.create>;
type Card = ReturnType<Scheduler['newCard']>;

const schedulers = new Map<string, Scheduler>();

function schedulerFor({ targetRecall, longestGapDays }: SchedulingSettings): Scheduler {
  const key = `${targetRecall}:${longestGapDays}`;
  let scheduler = schedulers.get(key);
  if (!scheduler) {
    scheduler = definition.create({
      config: {
        weights: FSRS6_DEFAULT_WEIGHTS,
        desiredRetention: targetRecall,
        maximumInterval: longestGapDays,
        enableShortTerm: false,
        learningSteps: [],
        relearningSteps: [],
        numRelearningSteps: 0,
      },
    });
    schedulers.set(key, scheduler);
  }
  return scheduler;
}

const grades: Record<ReviewRating, Grade> = { Forgot: Rating.Again, Hard: Rating.Hard, Easy: Rating.Good };

const day = 86_400_000;

function localDay(time: Date): number {
  return Date.parse(localDate(time)) / day;
}

function addLocalDays(time: Date, days: number): Date {
  const later = new Date(time);
  later.setDate(later.getDate() + days);
  return later;
}

function timeOf(value: unknown): Date | undefined {
  if (typeof value !== 'string') return undefined;
  const time = new Date(value);
  return Number.isNaN(time.getTime()) ? undefined : time;
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

// Without learning steps, every rated card is in review.
function storedCard(scheduler: Scheduler, value: unknown): { card: Card; lastReview: Date } | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const stored = value as Partial<FsrsState>;
  const lastReview = timeOf(stored.lastReviewAt);
  if (!lastReview || !finite(stored.stability) || stored.stability <= 0 || !finite(stored.difficulty)) return undefined;
  const card: Card = {
    ...scheduler.newCard({ now: 0 }),
    stability: stored.stability,
    difficulty: stored.difficulty,
    state: State.Review,
    scheduleStatus: 'review',
    reps: finite(stored.reps) ? stored.reps : 1,
    lapses: finite(stored.lapses) ? stored.lapses : 0,
    scheduledDays: finite(stored.scheduledDays) ? stored.scheduledDays : 0,
  };
  return { card, lastReview };
}

const asrsEase = { lowest: 1.3, highest: 2.5 };
const hardestDifficulty = 10;

// ASRS starts every note at its highest ease, as FSRS starts a recalled note at Good's difficulty.
function difficultyFromEase(scheduler: Scheduler, easeFactor: number): number {
  const easiest = scheduler.review({ card: scheduler.newCard({ now: 0 }), grade: Rating.Good, now: 0 }).card.difficulty;
  const ease = Math.min(asrsEase.highest, Math.max(asrsEase.lowest, easeFactor));
  const hardness = (asrsEase.highest - ease) / (asrsEase.highest - asrsEase.lowest);
  return easiest + hardness * (hardestDifficulty - easiest);
}

// FSRS's stability is the gap at which recall falls to 90%, the role ASRS's interval plays.
function cardFromAsrs(scheduler: Scheduler, data: StoredReviewData): Card {
  const interval = finite(data.interval) && data.interval >= 1 ? data.interval : 1;
  return {
    ...scheduler.newCard({ now: 0 }),
    stability: interval,
    difficulty: difficultyFromEase(scheduler, finite(data.easeFactor) ? data.easeFactor : asrsEase.highest),
    state: State.Review,
    scheduleStatus: 'review',
    reps: finite(data.repetitions) ? data.repetitions : 1,
    scheduledDays: interval,
  };
}

function startingPoint(scheduler: Scheduler, data: StoredReviewData): { card: Card; lastReview?: Date } {
  const fsrs = storedCard(scheduler, data.fsrs);
  const asrsReview = timeOf(data.lastReviewDate);
  if (fsrs && !(asrsReview && asrsReview > fsrs.lastReview)) return fsrs;
  if (asrsReview) return { card: cardFromAsrs(scheduler, data), lastReview: asrsReview };
  return { card: scheduler.newCard({ now: 0 }) };
}

function next(
  reviewData: StoredReviewData | null | undefined,
  rating: ReviewRating,
  settings: SchedulingSettings,
  now: Date,
): { card: Card; gap: number } {
  const scheduler = schedulerFor(settings);
  const { card, lastReview } = startingPoint(scheduler, reviewData ?? {});
  const elapsedDays = lastReview ? Math.max(0, localDay(now) - localDay(lastReview)) : 0;
  const result = scheduler.review({ card, grade: grades[rating], now: elapsedDays }).card;
  const gap = rating === 'Forgot' ? 1 : Math.min(settings.longestGapDays, Math.max(1, result.scheduledDays));
  return { card: { ...result, scheduledDays: gap }, gap };
}

/** The days until a note comes due again after each rating. */
export function ratingGaps(
  reviewData: StoredReviewData | null | undefined,
  settings: SchedulingSettings,
  now: Date = new Date(),
): Record<ReviewRating, number> {
  const gap = (rating: ReviewRating) => next(reviewData, rating, settings, now).gap;
  return { Forgot: gap('Forgot'), Hard: gap('Hard'), Easy: gap('Easy') };
}

/**
 * The review data a rating writes. It keeps ASRS's fields up to date from FSRS's gap,
 * so an app without FSRS goes on scheduling from it.
 */
export function rateNote(
  reviewData: StoredReviewData | null | undefined,
  rating: ReviewRating,
  settings: SchedulingSettings,
  now: Date = new Date(),
): FsrsReviewData {
  const data = reviewData ?? {};
  const { card, gap } = next(data, rating, settings, now);
  const reviewedAt = now.toISOString();
  return {
    ...data,
    easeFactor: finite(data.easeFactor) ? data.easeFactor : asrsEase.highest,
    interval: gap,
    repetitions: (finite(data.repetitions) ? data.repetitions : 0) + 1,
    nextReviewDate: addLocalDays(now, gap).toISOString(),
    lastReviewDate: reviewedAt,
    createdAt: data.createdAt ?? reviewedAt,
    updatedAt: reviewedAt,
    fsrs: { ...card, lastReviewAt: reviewedAt },
  };
}
