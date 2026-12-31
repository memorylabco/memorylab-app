import { localDate, rateNote, reviewDocument, schedulingSettings, type ReviewRating } from '@memorylab/core';
import { changeSettings, createDocument, getDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';

import { openAppDatabase } from './storage/appDatabase';
import { user } from './test/fakes';
import { fireEvent, renderRouter, screen, within } from './test/router';
import { signedIn } from './test/signedIn';

const now = new Date(2026, 2, 10, 9);
const at = (day: number, hour = 9) => new Date(2026, 2, day, hour);

let db: Database;

beforeEach(async () => {
  jest.useFakeTimers({ now });
  db = await openAppDatabase();
  db.delete(content).run();
  await signedIn();
});

afterEach(() => {
  jest.useRealTimers();
});

const notDue = { easeFactor: 2.3, interval: 20, repetitions: 3, nextReviewDate: at(25).toISOString(), lastReviewDate: at(5).toISOString() };

function note(id: string, fields: Record<string, unknown> = {}, userId = user.id) {
  createDocument(db, { id, userId, contentType: 'note', title: `Note ${id}`, content: '', reviewData: notDue, ...fields });
}

const rate = (noteId: string, rating: ReviewRating, time: Date, userId = user.id) =>
  createDocument(db, reviewDocument(userId, noteId, rating, time, { kind: 'recall' }));

const hard = () => screen.queryByLabelText('Notes you found hard');
const listed = () => within(hard()!).getAllByRole('link').map((row) => row.props.accessibilityLabel);
const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));
const openHome = () => renderRouter('./src/app', { initialUrl: '/' });

test('Home lists the notes last marked Hard or Forgot in the last three days with a review, latest first', async () => {
  createDocument(db, { id: 'bio', userId: user.id, contentType: 'deck', title: 'Biology' });
  createDocument(db, { id: 'paused', userId: user.id, contentType: 'deck', title: 'Paused', isArchived: true });
  note('hard', { topicId: 'bio' });
  note('forgot');
  note('since-easy');
  note('too-long-ago');
  note('archived', { isArchived: true });
  note('in-paused-deck', { topicId: 'paused' });
  note('theirs', {}, 'uid-2');
  rate('too-long-ago', 'Hard', at(2));
  rate('since-easy', 'Hard', at(5));
  rate('since-easy', 'Easy', at(7));
  rate('forgot', 'Forgot', at(7, 10));
  for (const id of ['archived', 'in-paused-deck']) rate(id, 'Hard', at(9));
  rate('theirs', 'Hard', at(9), 'uid-2');
  rate('hard', 'Hard', at(9, 11));

  await openHome();

  expect(within(hard()!).getByRole('header', { name: 'Notes you found hard' })).toBeVisible();
  expect(listed()).toEqual(['Note hard, Biology, marked Hard', 'Note forgot, Ungrouped, marked Forgot']);
  await fireEvent.press(within(hard()!).getByRole('link', { name: /^Note hard/ }));
  expect(screen).toHavePathname('/note/hard');
});

test('Home shows nothing of it when no note was found hard', async () => {
  note('easy');
  rate('easy', 'Easy', at(9));

  await openHome();

  expect(screen.getByText('Your decks')).toBeVisible();
  expect(hard()).toBeNull();
});

test('“Practise these” starts a session of exactly those listed, five at most, though none is due', async () => {
  for (let n = 1; n <= 6; n++) {
    note(`n${n}`);
    rate(`n${n}`, 'Hard', at(9, n));
  }
  note('due', { reviewData: { ...notDue, nextReviewDate: at(1).toISOString() } });
  await openHome();
  expect(listed()).toHaveLength(5);

  await press('Practise these 5');

  expect(screen).toHavePathname('/revision');
  const asked: string[] = [];
  for (let n = 1; n <= 5; n++) {
    expect(screen.getByText(`Card ${n} of 5`)).toBeVisible();
    await press('Show note');
    asked.push(screen.getByRole('header', { name: /^Note / }).props.children);
    await press(/^Easy/);
  }
  expect(asked).toEqual(['Note n6', 'Note n5', 'Note n4', 'Note n3', 'Note n2']);
  expect(screen.getByRole('header', { name: 'Session complete' })).toBeVisible();
  await press('Done');
  expect(screen).toHavePathname('/');
  // The five were marked Easy, which leaves the sixth.
  expect(listed()).toEqual(['Note n1, Ungrouped, marked Hard']);
});

test('practising one note schedules it from today as any rating does, and records the review', async () => {
  note('only');
  rate('only', 'Forgot', at(9));
  await openHome();

  await press('Practise this note');
  await press('Show note');
  await press(/^Hard/);

  expect(getDocument(db, user.id, 'only')?.reviewData).toEqual(rateNote(notDue, 'Hard', schedulingSettings(), now));
  expect(getDocument(db, user.id, `review-only-${localDate(now)}`)).toMatchObject({ rating: 'Hard' });
});

test('a note out of revision can be practised, and stays out', async () => {
  const { nextReviewDate: _, ...stopped } = notDue;
  note('stopped', { reviewData: stopped });
  rate('stopped', 'Hard', at(9));
  await openHome();

  await press('Practise this note');
  expect(screen.getByText('Card 1 of 1')).toBeVisible();
  await press('Show note');
  await press('Easy');

  expect(screen.getByRole('header', { name: 'Session complete' })).toBeVisible();
  expect(getDocument(db, user.id, 'stopped')?.reviewData).not.toHaveProperty('nextReviewDate');
});

test('a note archived from its card as it is practised takes the card with it', async () => {
  for (const [n, id] of ['first', 'second'].entries()) {
    note(id);
    rate(id, 'Hard', at(9, 12 - n));
  }
  await openHome();
  await press('Practise these 2');

  await press('More options');
  await press('Archive');

  expect(screen.getByText('Card 1 of 1')).toBeVisible();
  expect(screen.getByRole('header', { name: 'Note second' })).toBeVisible();
});

test('a session of notes gone since, or by a link naming none, opens Revise instead', async () => {
  note('gone', { isArchived: true });

  await renderRouter('./src/app', { initialUrl: '/revision?notes=gone,never' });

  expect(screen).toHavePathname('/revise');
});

test('a session asks no more notes than the settings allow', async () => {
  changeSettings(db, user.id, { revisionNotesCount: 5 });
  for (let n = 1; n <= 7; n++) note(`n${n}`);

  await renderRouter('./src/app', { initialUrl: '/revision?notes=n1,n2,n3,n4,n5,n6,n7' });

  expect(screen.getByText('Card 1 of 5')).toBeVisible();
});
