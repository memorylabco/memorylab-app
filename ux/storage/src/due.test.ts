import type { SchedulingSettings } from '@memorylab/core';
import { beforeEach, expect, test } from 'vitest';

import { createDocument, deleteDocument, notesDueToday, notesDueWithin, reviews, saveRating } from './content';
import type { Database } from './database';
import { openDatabase } from './test/nodeDatabase';

const alice = 'alice';
const bob = 'bob';
const settings: SchedulingSettings = { targetRecall: 0.9, longestGapDays: 365, forgotButton: false };

let db: Database;
let opened = 0;

beforeEach(() => {
  db = openDatabase(`due-${++opened}.db`);
});

// Local times; months count from 0, so 10 is November.
const at = (day: number, hours: number, minutes = 0) => new Date(2026, 10, day, hours, minutes);

function noteDue(id: string, due: Date, fields: Record<string, unknown> = {}, userId = alice) {
  return createDocument(db, {
    id,
    userId,
    contentType: 'note',
    title: id,
    content: '',
    reviewData: { repetitions: 3, nextReviewDate: due.toISOString() },
    ...fields,
  });
}

const ids = (docs: { id: string }[]) => docs.map((doc) => doc.id).sort();

test("counts a note due late tonight as due today, and one due just after local midnight as tomorrow's", () => {
  const justBeforeMidnight = at(27, 23, 50);
  // Both fall on the same UTC day, so only the local day tells them apart.
  expect(at(27, 23, 59).toISOString().slice(0, 10)).toBe(at(28, 0, 10).toISOString().slice(0, 10));
  noteDue('tonight', at(27, 23, 59));
  noteDue('after-midnight', at(28, 0, 10));

  expect(ids(notesDueToday(db, alice, justBeforeMidnight))).toEqual(['tonight']);
});

test('just after local midnight, counts a note due later that local day, though its UTC day is the next one', () => {
  const justAfterMidnight = at(28, 0, 30);
  expect(at(28, 20).toISOString().slice(0, 10)).not.toBe(justAfterMidnight.toISOString().slice(0, 10));
  noteDue('this-evening', at(28, 20));
  noteDue('tomorrow-morning', at(29, 7));

  expect(ids(notesDueToday(db, alice, justAfterMidnight))).toEqual(['this-evening']);
});

test("counts overdue notes as due today, but not archived or deleted notes, notes in an archived deck, or another user's", () => {
  const now = at(27, 9);
  createDocument(db, { id: 'shelved', userId: alice, contentType: 'deck', title: 'Shelved', isArchived: true });
  noteDue('overdue', at(20, 9));
  noteDue('archived', at(27, 8), { isArchived: true });
  noteDue('deleted', at(27, 8));
  deleteDocument(db, alice, 'deleted');
  noteDue('in-archived-deck', at(27, 8), { topicId: 'shelved' });
  noteDue('theirs', at(27, 8), {}, bob);

  expect(ids(notesDueToday(db, alice, now))).toEqual(['overdue']);
});

test('lists the notes due within a number of local days, today being the first', () => {
  const now = at(27, 23, 50);
  noteDue('today', at(27, 23, 55));
  noteDue('tomorrow', at(28, 23, 59));
  noteDue('day-after', at(29, 0, 5));

  expect(ids(notesDueWithin(db, alice, 1, now))).toEqual(['today']);
  expect(ids(notesDueWithin(db, alice, 2, now))).toEqual(['today', 'tomorrow']);
  expect(ids(notesDueWithin(db, alice, 3, now))).toEqual(['day-after', 'today', 'tomorrow']);
});

test('lists the review documents ratings saved, without deleted ones or those of another user', () => {
  noteDue('n1', at(20, 9));
  noteDue('n2', at(20, 9));
  noteDue('n3', at(20, 9), {}, bob);
  saveRating(db, alice, 'n1', 'Hard', { kind: 'recall' }, settings, at(26, 9));
  saveRating(db, alice, 'n2', 'Easy', { kind: 'recall' }, settings, at(27, 9));
  saveRating(db, bob, 'n3', 'Easy', { kind: 'recall' }, settings, at(27, 9));
  deleteDocument(db, alice, 'review-n2-2026-11-27');

  expect(reviews(db, alice)).toEqual([
    expect.objectContaining({ noteId: 'n1', date: '2026-11-26', rating: 'Hard', reviewedAt: at(26, 9).toISOString() }),
  ]);
});
