/**
 * ASRS (Adaptive Spaced Repetition System) Algorithm
 */

export interface ReviewData {
  easeFactor: number;
  interval: number;
  repetitions: number;
  nextReviewDate: string;
  lastReviewDate?: string;
  createdAt: string;
  updatedAt: string;
}

// ASRS Algorithm Constants
const MIN_EASE_FACTOR = 1.3;
const MAX_EASE_FACTOR = 2.5;
const EASE_FACTOR_DECREASE = 0.15;
const EASE_FACTOR_INCREASE = 0.1;
const INITIAL_INTERVAL_DAYS = 1;
const MIN_INTERVAL_DAYS = 1;
const MAX_INTERVAL_DAYS = 365;
const DEFAULT_EASE_FACTOR = 2.5;

// Hard interval multiplier: user-configurable (see SettingsCore.jsx).
// Capped at 1.0 so a 'Hard' response never grows the interval (only Easy
// should do that); the floor of 0.5 lets Hard actively shrink the interval,
// so a note the user keeps struggling with converges back toward frequent
// review instead of repeating the same gap forever.
export const MIN_HARD_INTERVAL_MULTIPLIER = 0.5;
export const MAX_HARD_INTERVAL_MULTIPLIER = 1.0;
export const DEFAULT_HARD_INTERVAL_MULTIPLIER = 1.0;

export type ReviewResponse = 'Easy' | 'Hard';

/**
 * Initialize review data with default values
 */
export function initializeReviewData(): ReviewData {
  const now = new Date().toISOString();
  const nextReviewDate = new Date(Date.now() + INITIAL_INTERVAL_DAYS * 24 * 60 * 60 * 1000).toISOString();

  return {
    easeFactor: DEFAULT_EASE_FACTOR,
    interval: INITIAL_INTERVAL_DAYS,
    repetitions: 0,
    nextReviewDate,
    lastReviewDate: undefined,
    createdAt: now,
    updatedAt: now
  };
}

/**
 * Calculate new review data based on spaced repetition algorithm
 */
export function calculateReviewData(
  currentData: ReviewData | null | undefined,
  response: ReviewResponse,
  hardIntervalMultiplier: number = DEFAULT_HARD_INTERVAL_MULTIPLIER
): ReviewData {
  const now = new Date().toISOString();

  // Fill in any missing fields with defaults — currentData may be partial
  // (e.g. hand-authored demo/seed data that predates this shape).
  const data = { ...initializeReviewData(), ...currentData };

  // Clamp defensively — this value can come from persisted user settings.
  const clampedHardIntervalMultiplier = Math.min(
    MAX_HARD_INTERVAL_MULTIPLIER,
    Math.max(MIN_HARD_INTERVAL_MULTIPLIER, hardIntervalMultiplier)
  );

  let newEaseFactor: number;
  let newInterval: number;

  if (response === 'Hard') {
    newEaseFactor = Math.max(MIN_EASE_FACTOR, data.easeFactor - EASE_FACTOR_DECREASE);
    newInterval = Math.max(MIN_INTERVAL_DAYS, Math.round(data.interval * clampedHardIntervalMultiplier));
  } else {
    // Easy
    newEaseFactor = Math.min(MAX_EASE_FACTOR, data.easeFactor + EASE_FACTOR_INCREASE);
    newInterval = Math.round(data.interval * data.easeFactor);
  }

  newInterval = Math.min(MAX_INTERVAL_DAYS, newInterval);

  return {
    ...data,
    easeFactor: newEaseFactor,
    interval: newInterval,
    repetitions: data.repetitions + 1,
    nextReviewDate: new Date(Date.now() + newInterval * 24 * 60 * 60 * 1000).toISOString(),
    lastReviewDate: now,
    updatedAt: now
  };
}
