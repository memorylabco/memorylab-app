import type { SchedulingSettings } from '@memorylab/core';
import { beforeEach, expect, test } from 'vitest';

import {
  allNotes,
  createDocument,
  documentsToPush,
  dueNotes,
  getDocument,
  noteCounts,
  notesByDeck,
  notesDueToday,
  notesDueTodayByDeck,
  notesDueWithin,
  resumeRevising,
  reviews,
  saveRating,
  stopRevising,
} from './content';
import { searchCards, searchNotes } from './searchEverything';
import type { Database } from './database';
import { openDatabase } from './test/nodeDatabase';

const alice = 'alice';
const settings: SchedulingSettings = { targetRecall: 0.9, longestGapDays: 365, forgotButton: false };

let db: Database;
let opened = 0;

beforeEach(() => {
  db = openDatabase(`revising-${++opened}.db`);
});

// Local times; months count from 0, so 10 is November.
const at = (day: number, hours: number, minutes = 0) => new Date(2026, 10, day, hours, minutes);

const schedule = {
  easeFactor: 2.3,
  interval: 4,
  repetitions: 3,
  lastReviewDate: at(16, 9).toISOString(),
  nextReviewDate: at(20, 9).toISOString(),
};

function overdueNote(id: string) {
  return createDocument(db, {
    id,
    userId: alice,
    contentType: 'note',
    title: 'Mitochondria',
    content: 'Powerhouse of the cell',
    topicId: 'd1',
    flashcard: { front: 'What makes ATP?', back: 'Mitochondria' },
    reviewData: schedule,
  });
}

const ids = (docs: { id: string }[]) => docs.map((doc) => doc.id).sort();

test('a note stopped from revision is due nowhere, however far ahead', () => {
  overdueNote('stopped');
  overdueNote('revised');

  stopRevising(db, alice, 'stopped');

  const now = at(27, 9);
  expect(ids(dueNotes(db, alice, new Date(2099, 0, 1)))).toEqual(['revised']);
  expect(ids(notesDueToday(db, alice, now))).toEqual(['revised']);
  expect(ids(notesDueWithin(db, alice, 3650, now))).toEqual(['revised']);
  expect(notesDueTodayByDeck(db, alice, now)).toEqual([{ deckId: 'd1', count: 1 }]);
});

test('a note stopped from revision stays in the library, its deck and search', () => {
  overdueNote('n1');

  stopRevising(db, alice, 'n1');

  expect(ids(allNotes(db, alice))).toEqual(['n1']);
  expect(ids(notesByDeck(db, alice, 'd1'))).toEqual(['n1']);
  expect(noteCounts(db, alice, ['d1'])).toEqual(new Map([['d1', 1]]));
  expect(ids(searchNotes(db, alice, 'powerhouse'))).toEqual(['n1']);
  expect(searchCards(db, alice, 'atp').map((match) => match.note.id)).toEqual(['n1']);
});

test('stopping revision pushes the note with its schedule but no due date', () => {
  overdueNote('n1');

  stopRevising(db, alice, 'n1');

  const { nextReviewDate: _, ...rest } = schedule;
  const pushed = documentsToPush(db, alice).find((doc) => doc.id === 'n1');
  expect(pushed?.reviewData).toEqual(rest);
});

test('revising a stopped note again makes it due the next local day', () => {
  overdueNote('n1');
  stopRevising(db, alice, 'n1');
  const lateTonight = at(27, 23, 50);

  resumeRevising(db, alice, 'n1', lateTonight);

  expect(notesDueToday(db, alice, lateTonight)).toEqual([]);
  expect(ids(notesDueToday(db, alice, at(28, 0, 1)))).toEqual(['n1']);
  expect(ids(dueNotes(db, alice, at(28, 0, 1)))).toEqual(['n1']);
  expect(getDocument(db, alice, 'n1')?.reviewData).toMatchObject({ ...schedule, nextReviewDate: at(28, 0).toISOString() });
  expect(ids(documentsToPush(db, alice))).toEqual(['n1']);
});

test('rating a stopped note, as practice does, saves the rating and leaves the note stopped', () => {
  overdueNote('n1');
  stopRevising(db, alice, 'n1');

  saveRating(db, alice, 'n1', 'Hard', { kind: 'recall' }, settings, at(27, 9));

  expect(reviews(db, alice)).toEqual([expect.objectContaining({ noteId: 'n1', rating: 'Hard' })]);
  expect(getDocument(db, alice, 'n1')?.reviewData).toMatchObject({ repetitions: 4, lastReviewDate: at(27, 9).toISOString() });
  expect(getDocument(db, alice, 'n1')?.reviewData).not.toHaveProperty('nextReviewDate');
  expect(dueNotes(db, alice, new Date(2099, 0, 1))).toEqual([]);
});
