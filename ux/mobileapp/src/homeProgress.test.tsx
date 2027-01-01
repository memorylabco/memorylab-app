import { reviewDocument, type ReviewRating } from '@memorylab/core';
import { createDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';

import { openAppDatabase } from './storage/appDatabase';
import { user } from './test/fakes';
import { act, fireEvent, renderRouter, screen } from './test/router';
import { signedIn } from './test/signedIn';

// The notes, reviews and times of web v2's own Home tests. 26 November 2026 is a Thursday.
const at = (day: number, hours = 9, minutes = 0, month = 10) => new Date(2026, month, day, hours, minutes);

let db: Database;

beforeEach(async () => {
  jest.useFakeTimers({ now: at(26, 23, 50) });
  db = await openAppDatabase();
  db.delete(content).run();
  await signedIn();
});

afterEach(() => {
  jest.useRealTimers();
});

const due = (time: Date, repetitions = 3) => ({ reviewData: { repetitions, nextReviewDate: time.toISOString() } });

function note(id: string, fields: Record<string, unknown> = {}, userId = user.id) {
  createDocument(db, { id, userId, contentType: 'note', title: id, content: '', ...fields });
}

function noteMadeAt(time: Date, id: string, fields: Record<string, unknown> = {}, userId = user.id) {
  const now = new Date();
  jest.setSystemTime(time);
  note(id, fields, userId);
  jest.setSystemTime(now);
}

const rate = (noteId: string, rating: ReviewRating, time: Date, userId = user.id) =>
  createDocument(db, reviewDocument(userId, noteId, rating, time, { kind: 'recall' }));

const openHome = () => renderRouter('./src/app', { initialUrl: '/' });
const chart = (name: RegExp) => screen.getByRole('image', { name }).props.accessibilityLabel;

test('Home counts the notes revised this week, and on each day from Monday to today', async () => {
  rate('a', 'Easy', at(22, 20));
  rate('a', 'Easy', at(23));
  rate('b', 'Hard', at(23, 18));
  rate('b', 'Easy', at(24));
  rate('c', 'Easy', at(24));
  rate('a', 'Hard', at(26, 8));
  rate('b', 'Easy', at(26));
  rate('c', 'Forgot', at(26, 23));
  rate('d', 'Easy', at(26), 'someone-else');

  await openHome();

  expect(screen.getByLabelText('7 notes revised this week')).toBeVisible();
  expect(screen.getByText('23–29 Nov')).toBeVisible();
  expect(chart(/^Notes revised per day/)).toBe(
    'Notes revised per day this week: Monday 2, Tuesday 2, Wednesday 0, Thursday 3 so far',
  );
});

test('Home counts the notes captured since Monday, without archived ones or another account’s', async () => {
  noteMadeAt(at(22, 23, 30), 'sunday');
  noteMadeAt(at(23, 0, 10), 'monday');
  noteMadeAt(at(26), 'today');
  noteMadeAt(at(26), 'archived', { isArchived: true });
  noteMadeAt(at(26), 'theirs', {}, 'someone-else');

  await openHome();

  expect(screen.getByLabelText('2 notes captured this week')).toBeVisible();
});

test('Home says how many notes are New, Learning, Young and Mature', async () => {
  createDocument(db, { id: 'shelved', userId: user.id, contentType: 'deck', title: 'Shelved', isArchived: true });
  note('never-rated');
  note('new', due(at(27), 0));
  note('once', due(at(27), 1));
  note('twice-far-off', due(at(26, 9, 0, 11), 2));
  note('thrice-overdue', due(at(20)));
  note('20-days', due(at(16, 23, 59, 11)));
  // 20 days and 20 minutes from now, but 21 local days.
  note('21-days', { ...due(at(17, 0, 10, 11)), topicId: 'shelved' });
  note('22-days', due(at(18, 9, 0, 11), 7));
  note('archived', { isArchived: true });
  note('theirs', {}, 'someone-else');

  await openHome();

  expect(chart(/^8 notes/)).toBe('8 notes: 2 new, 2 learning, 2 young and 2 mature');
});

test('rating a note moves it on Home from New to Learning, and into today’s count', async () => {
  note('a', due(at(26), 0));

  await openHome();
  expect(chart(/^1 note/)).toBe('1 note: 1 new, 0 learning, 0 young and 0 mature');
  expect(screen.getByLabelText('0 notes revised this week')).toBeVisible();

  await fireEvent.press(screen.getByRole('button', { name: 'Start revision' }));
  await fireEvent.press(screen.getByRole('button', { name: /^Start/ }));
  await fireEvent.press(screen.getByRole('button', { name: 'Show note' }));
  await fireEvent.press(screen.getByRole('button', { name: /^Easy/ }));
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await fireEvent.press(screen.getByRole('tab', { name: 'Home' }));

  expect(chart(/^1 note/)).toBe('1 note: 0 new, 1 learning, 0 young and 0 mature');
  expect(screen.getByLabelText('1 note revised this week')).toBeVisible();
  expect(chart(/^Notes revised per day/)).toMatch(/Thursday 1 so far$/);
});

test('Home’s week moves on at midnight while it is open', async () => {
  jest.setSystemTime(at(29, 23, 59));
  await signedIn();
  rate('a', 'Easy', at(29));

  await openHome();
  expect(screen.getByLabelText('1 note revised this week')).toBeVisible();

  await act(() => jest.advanceTimersByTimeAsync(60_000));

  expect(screen.getByLabelText('0 notes revised this week')).toBeVisible();
  expect(chart(/^Notes revised per day/)).toBe('Notes revised per day this week: Monday 0 so far');
});
