import { localDate, rateNote, type ContentDocument, type SchedulingSettings } from '@memorylab/core';
import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { documentsToPush, getDocument, saveRating, storePull } from './content';
import type { Database } from './database';
import { openDatabase } from './test/nodeDatabase';

const alice = 'alice';
const settings: SchedulingSettings = { targetRecall: 0.9, longestGapDays: 365, forgotButton: false };

let db: Database;
let opened = 0;

// Local times, so the review's date is the same in any time zone.
const morning = new Date(2026, 2, 1, 9, 0);
const evening = new Date(2026, 2, 1, 18, 0);
const reviewId = `review-n1-${localDate(morning)}`;

const asrs = {
  easeFactor: 2.3,
  interval: 4,
  repetitions: 3,
  lastReviewDate: new Date(2026, 1, 24, 9, 0).toISOString(),
  nextReviewDate: new Date(2026, 1, 28, 9, 0).toISOString(),
};

function pulled(doc: Partial<ContentDocument> & { id: string; contentType: string }): ContentDocument {
  const copy = { userId: alice, createdAt: 1000, updatedAt: 1000, _deleted: false, serverEtag: `"${doc.id}"`, ...doc };
  storePull(db, alice, [copy], { token: `pulled-${doc.id}` });
  return copy;
}

beforeEach(() => {
  vi.useFakeTimers({ now: morning });
  db = openDatabase(`rating-${++opened}.db`);
  pulled({ id: 'n1', contentType: 'note', title: 'Mitochondria', content: '', reviewData: asrs });
});

afterEach(() => {
  vi.useRealTimers();
});

const pushedIds = () =>
  documentsToPush(db, alice)
    .map((doc) => doc.id)
    .sort();

test("a rating saves the note's next review and that day's review document, both for the next push", () => {
  saveRating(db, alice, 'n1', 'Hard', settings, morning);

  expect(pushedIds()).toEqual(expect.arrayContaining(['n1', reviewId]));
  expect(getDocument(db, alice, 'n1')?.reviewData).toEqual(rateNote(asrs, 'Hard', settings, morning));
  expect(getDocument(db, alice, reviewId)).toMatchObject({
    contentType: 'review',
    noteId: 'n1',
    date: localDate(morning),
    rating: 'Hard',
    reviewedAt: morning.toISOString(),
  });
});

test("a second rating the same day replaces that day's review document, keeping the ETag of the one pulled", () => {
  saveRating(db, alice, 'n1', 'Hard', settings, morning);
  const { serverEtag } = pulled({ ...getDocument(db, alice, reviewId)!, id: reviewId, contentType: 'review' });
  vi.setSystemTime(evening);

  saveRating(db, alice, 'n1', 'Easy', settings, evening);

  const reviews = documentsToPush(db, alice).filter((doc) => doc.contentType === 'review');
  expect(reviews).toEqual([
    expect.objectContaining({ id: reviewId, rating: 'Easy', reviewedAt: evening.toISOString(), serverEtag, _deleted: false }),
  ]);
});

test('a rating that fails part-way leaves the note and its review document as they were', () => {
  db.run(
    sql`create trigger no_reviews before insert on content when new.content_type = 'review'
      begin select raise(abort, 'disk full'); end`,
  );

  expect(() => saveRating(db, alice, 'n1', 'Easy', settings, morning)).toThrow('disk full');

  expect(pushedIds()).toEqual([]);
  expect(getDocument(db, alice, 'n1')?.reviewData).toEqual(asrs);
  expect(getDocument(db, alice, reviewId)).toBeUndefined();
});
