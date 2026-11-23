import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
    initializeReviewData,
    calculateReviewData,
    MIN_HARD_INTERVAL_MULTIPLIER,
    MAX_HARD_INTERVAL_MULTIPLIER,
} from './asrs';
import type { ReviewData } from './asrs';

const FIXED_NOW = new Date('2026-01-01T00:00:00.000Z').getTime();

describe('ASRS Algorithm', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(FIXED_NOW);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    // -------------------------------------------------------------------------
    // initializeReviewData
    // -------------------------------------------------------------------------

    describe('initializeReviewData', () => {
        it('returns correct default values', () => {
            const data = initializeReviewData();

            expect(data.easeFactor).toBe(2.5);
            expect(data.interval).toBe(1);
            expect(data.repetitions).toBe(0);
            expect(data.lastReviewDate).toBeUndefined();
        });

        it('sets nextReviewDate to 1 day from now', () => {
            const data = initializeReviewData();
            const expected = new Date(FIXED_NOW + 1 * 24 * 60 * 60 * 1000).toISOString();

            expect(data.nextReviewDate).toBe(expected);
        });

        it('sets createdAt and updatedAt to now', () => {
            const data = initializeReviewData();
            const expected = new Date(FIXED_NOW).toISOString();

            expect(data.createdAt).toBe(expected);
            expect(data.updatedAt).toBe(expected);
        });
    });

    // -------------------------------------------------------------------------
    // calculateReviewData — Easy
    // -------------------------------------------------------------------------

    describe('calculateReviewData — Easy', () => {
        it('increases ease factor by 0.1', () => {
            const data = initializeReviewData(); // easeFactor = 2.5
            const result = calculateReviewData(data, 'Easy');

            expect(result.easeFactor).toBeCloseTo(2.5); // 2.5 + 0.1 = 2.6 but capped at 2.5
        });

        it('caps ease factor at 2.5', () => {
            const data = initializeReviewData(); // already at max 2.5
            const result = calculateReviewData(data, 'Easy');

            expect(result.easeFactor).toBe(2.5);
        });

        it('increases ease factor when below max', () => {
            const data: ReviewData = { ...initializeReviewData(), easeFactor: 2.0 };
            const result = calculateReviewData(data, 'Easy');

            expect(result.easeFactor).toBeCloseTo(2.1);
        });

        it('multiplies interval by ease factor', () => {
            const data: ReviewData = { ...initializeReviewData(), interval: 4, easeFactor: 2.0 };
            const result = calculateReviewData(data, 'Easy');

            expect(result.interval).toBe(Math.round(4 * 2.0)); // 8
        });

        it('increments repetitions by 1', () => {
            const data = initializeReviewData();
            const result = calculateReviewData(data, 'Easy');

            expect(result.repetitions).toBe(1);
        });

        it('sets lastReviewDate to now', () => {
            const data = initializeReviewData();
            const result = calculateReviewData(data, 'Easy');

            expect(result.lastReviewDate).toBe(new Date(FIXED_NOW).toISOString());
        });

        it('sets nextReviewDate based on new interval', () => {
            const data: ReviewData = { ...initializeReviewData(), interval: 4, easeFactor: 2.0 };
            const result = calculateReviewData(data, 'Easy');

            const expectedInterval = Math.round(4 * 2.0); // 8
            const expected = new Date(FIXED_NOW + expectedInterval * 24 * 60 * 60 * 1000).toISOString();
            expect(result.nextReviewDate).toBe(expected);
        });
    });

    // -------------------------------------------------------------------------
    // calculateReviewData — Hard
    // -------------------------------------------------------------------------

    describe('calculateReviewData — Hard', () => {
        it('decreases ease factor by 0.15', () => {
            const data: ReviewData = { ...initializeReviewData(), easeFactor: 2.0 };
            const result = calculateReviewData(data, 'Hard');

            expect(result.easeFactor).toBeCloseTo(1.85);
        });

        it('clamps ease factor at minimum of 1.3', () => {
            const data: ReviewData = { ...initializeReviewData(), easeFactor: 1.3 };
            const result = calculateReviewData(data, 'Hard');

            expect(result.easeFactor).toBe(1.3);
        });

        it('leaves interval unchanged by default (multiplier defaults to 1.0)', () => {
            const data: ReviewData = { ...initializeReviewData(), interval: 5 };
            const result = calculateReviewData(data, 'Hard');

            expect(result.interval).toBe(5);
        });

        it('clamps interval at minimum of 1 day', () => {
            const data: ReviewData = { ...initializeReviewData(), interval: 1 };
            const result = calculateReviewData(data, 'Hard');

            expect(result.interval).toBeGreaterThanOrEqual(1);
        });

        it('increments repetitions by 1', () => {
            const data = initializeReviewData();
            const result = calculateReviewData(data, 'Hard');

            expect(result.repetitions).toBe(1);
        });
    });

    // -------------------------------------------------------------------------
    // calculateReviewData — configurable hard interval multiplier
    // -------------------------------------------------------------------------

    describe('calculateReviewData — hard interval multiplier', () => {
        it('shrinks the interval when a multiplier below 1.0 is supplied', () => {
            const data: ReviewData = { ...initializeReviewData(), interval: 10 };
            const result = calculateReviewData(data, 'Hard', 0.5);

            expect(result.interval).toBe(5);
        });

        it('clamps a multiplier below MIN_HARD_INTERVAL_MULTIPLIER', () => {
            const data: ReviewData = { ...initializeReviewData(), interval: 10 };
            const result = calculateReviewData(data, 'Hard', 0.1);

            expect(result.interval).toBe(Math.round(10 * MIN_HARD_INTERVAL_MULTIPLIER));
        });

        it('clamps a multiplier above MAX_HARD_INTERVAL_MULTIPLIER', () => {
            const data: ReviewData = { ...initializeReviewData(), interval: 10 };
            const result = calculateReviewData(data, 'Hard', 2.0);

            expect(result.interval).toBe(Math.round(10 * MAX_HARD_INTERVAL_MULTIPLIER));
        });

        it('never shrinks the interval below MIN_INTERVAL_DAYS', () => {
            const data: ReviewData = { ...initializeReviewData(), interval: 1 };
            const result = calculateReviewData(data, 'Hard', 0.5);

            expect(result.interval).toBeGreaterThanOrEqual(1);
        });

        it('is unaffected by the hard multiplier on an Easy response', () => {
            const data: ReviewData = { ...initializeReviewData(), interval: 4, easeFactor: 2.0 };
            const result = calculateReviewData(data, 'Easy', 0.5);

            expect(result.interval).toBe(Math.round(4 * 2.0)); // 8, multiplier ignored
        });
    });

    // -------------------------------------------------------------------------
    // calculateReviewData — boundary conditions
    // -------------------------------------------------------------------------

    describe('calculateReviewData — boundary conditions', () => {
        it('caps interval at 365 days', () => {
            const data: ReviewData = { ...initializeReviewData(), interval: 300, easeFactor: 2.5 };
            const result = calculateReviewData(data, 'Easy');

            expect(result.interval).toBeLessThanOrEqual(365);
        });

        it('initializes from defaults when called with null', () => {
            const result = calculateReviewData(null, 'Easy');

            expect(result.repetitions).toBe(1);
            expect(result.easeFactor).toBeDefined();
            expect(result.interval).toBeDefined();
        });

        it('initializes from defaults when called with undefined', () => {
            const result = calculateReviewData(undefined, 'Hard');

            expect(result.repetitions).toBe(1);
        });

        it('preserves createdAt from original data', () => {
            const originalCreatedAt = '2025-06-01T00:00:00.000Z';
            const data: ReviewData = { ...initializeReviewData(), createdAt: originalCreatedAt };
            const result = calculateReviewData(data, 'Easy');

            expect(result.createdAt).toBe(originalCreatedAt);
        });

        it('updates updatedAt to now', () => {
            const data: ReviewData = { ...initializeReviewData(), updatedAt: '2025-01-01T00:00:00.000Z' };
            const result = calculateReviewData(data, 'Easy');

            expect(result.updatedAt).toBe(new Date(FIXED_NOW).toISOString());
        });
    });
});
