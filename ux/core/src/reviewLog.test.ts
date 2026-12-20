import { describe, it, expect } from 'vitest';
import { notesFoundHard, reviewDocument, reviewsPerDay, type SavedReview } from './reviewLog';
import type { ReviewRating } from './reviewRating';

// Months count from 0, so 10 is November.
const at = (day: number, hours = 9, minutes = 0) => new Date(2026, 10, day, hours, minutes);

const recall = { kind: 'recall' } as const;

const saved = (noteId: string, rating: ReviewRating, time: Date, deleted = false): SavedReview => ({
  ...reviewDocument('uid-1', noteId, rating, time, recall),
  _deleted: deleted,
});

describe('reviewDocument', () => {
  it('records the note, its local date, the rating, the time and the exercise asked', () => {
    const time = at(17, 14, 5);

    expect(reviewDocument('uid-1', 'note-1', 'Hard', time, { kind: 'flashcard' })).toEqual({
      id: 'review-note-1-2026-11-17',
      userId: 'uid-1',
      contentType: 'review',
      noteId: 'note-1',
      date: '2026-11-17',
      rating: 'Hard',
      reviewedAt: time.toISOString(),
      exercise: 'flashcard',
      connectionId: null,
    });
  });

  it('records the connection an exercise on a connection asked through', () => {
    const review = reviewDocument('uid-1', 'note-1', 'Easy', at(17), { kind: 'relate', connectionId: 'connection-6-note-1-note-2' });

    expect(review).toMatchObject({ exercise: 'relate', connectionId: 'connection-6-note-1-note-2' });
  });

  it('dates a review just after local midnight on the local day, not the UTC one', () => {
    const justAfterMidnight = at(18, 0, 30);
    expect(justAfterMidnight.getTimezoneOffset()).not.toBe(0);

    const review = reviewDocument('uid-1', 'note-1', 'Easy', justAfterMidnight, recall);

    expect(review.date).toBe('2026-11-18');
    expect(review.id).toBe('review-note-1-2026-11-18');
    expect(reviewDocument('uid-1', 'note-1', 'Easy', at(17, 23, 59), recall).date).toBe('2026-11-17');
  });

  it('gives two ratings of a note on one local day the same id, so the later one replaces the earlier when saved', () => {
    const store = new Map<string, { rating: ReviewRating }>();
    for (const review of [reviewDocument('uid-1', 'note-1', 'Hard', at(17, 0, 5), recall), reviewDocument('uid-1', 'note-1', 'Easy', at(17, 23, 55), recall)]) {
      store.set(review.id, review);
    }

    expect([...store.values()].map((review) => review.rating)).toEqual(['Easy']);
  });

  it('gives a different id on another day or for another note', () => {
    const first = reviewDocument('uid-1', 'note-1', 'Hard', at(17), recall);

    expect(reviewDocument('uid-1', 'note-1', 'Hard', at(18), recall).id).not.toBe(first.id);
    expect(reviewDocument('uid-1', 'note-2', 'Hard', at(17), recall).id).not.toBe(first.id);
  });
});

describe('reviewsPerDay', () => {
  it('counts the notes reviewed on each date', () => {
    const reviews = [saved('a', 'Easy', at(17)), saved('b', 'Hard', at(17)), saved('c', 'Forgot', at(17)), saved('a', 'Easy', at(18))];

    expect(reviewsPerDay(reviews)).toEqual(
      new Map([
        ['2026-11-17', 3],
        ['2026-11-18', 1],
      ]),
    );
  });

  it('counts a review on the date it was saved with, whatever time zone it was made in', () => {
    // Made at 18:00 on 17 November in Los Angeles, which is 18 November in UTC and here.
    const fromLosAngeles: SavedReview = {
      id: 'review-a-2026-11-17',
      userId: 'uid-1',
      contentType: 'review',
      noteId: 'a',
      date: '2026-11-17',
      rating: 'Easy',
      reviewedAt: '2026-11-18T02:00:00.000Z',
      _deleted: false,
    };

    expect(reviewsPerDay([fromLosAngeles])).toEqual(new Map([['2026-11-17', 1]]));
  });

  it('counts a note rated twice on one day once', () => {
    expect(reviewsPerDay([saved('a', 'Hard', at(17, 8)), saved('a', 'Easy', at(17, 20))])).toEqual(new Map([['2026-11-17', 1]]));
  });

  it('skips deleted reviews', () => {
    const reviews = [saved('a', 'Easy', at(17)), saved('b', 'Easy', at(17), true), saved('c', 'Easy', at(18), true)];

    expect(reviewsPerDay(reviews)).toEqual(new Map([['2026-11-17', 1]]));
  });
});

describe('notesFoundHard', () => {
  it('lists the notes last rated Hard or Forgot on the last days with a review, most recent first', () => {
    const reviews = [
      saved('too-old', 'Hard', at(10)),
      saved('a', 'Hard', at(14)),
      saved('b', 'Forgot', at(16)),
      saved('c', 'Easy', at(16)),
      saved('d', 'Hard', at(17)),
    ];

    expect(notesFoundHard(reviews, 3)).toEqual(['d', 'b', 'a']);
  });

  it('leaves out a note rated Hard and then Easy on the same day', () => {
    const hard = saved('a', 'Hard', at(17, 8));
    const easy = saved('a', 'Easy', at(17, 20));

    expect(notesFoundHard([hard, easy], 3)).toEqual([]);
    expect(notesFoundHard([easy, hard], 3)).toEqual([]);
  });

  it('leaves out a note rated Hard on an earlier day and Easy since', () => {
    expect(notesFoundHard([saved('a', 'Hard', at(16)), saved('a', 'Easy', at(17))], 3)).toEqual([]);
  });

  it('lists a note rated Easy on an earlier day and Hard since', () => {
    expect(notesFoundHard([saved('a', 'Easy', at(16)), saved('a', 'Hard', at(17))], 3)).toEqual(['a']);
  });

  it('skips deleted reviews, and a day with only deleted reviews is not one of the last days', () => {
    const reviews = [saved('a', 'Hard', at(15)), saved('b', 'Hard', at(16), true), saved('c', 'Easy', at(17), true)];

    expect(notesFoundHard(reviews, 1)).toEqual(['a']);
  });
});
