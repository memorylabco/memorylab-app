import { connection, localDate, rateNote, reviewDocument, schedulingSettings, type Exercise, type ReviewRating } from '@memorylab/core';
import { createDocument, getDocument, storePull, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { sql } from 'drizzle-orm';

import { openAppDatabase } from './storage/appDatabase';
import { network, setOffline, user } from './test/fakes';
import { editorPage, editorText } from './test/editorPage';
import { fireEvent, renderRouter, screen, waitFor, within } from './test/router';
import { signedIn } from './test/signedIn';

const now = new Date('2026-03-01T09:00:00.000Z');
const daysAgo = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

let db: Database;

beforeEach(async () => {
  jest.useFakeTimers({ now });
  db = await openAppDatabase();
  db.run(sql`drop trigger if exists full_disk`);
  db.delete(content).run();
  await signedIn();
});

afterEach(() => {
  jest.useRealTimers();
});

const dueReview = {
  easeFactor: 2.3,
  interval: 4,
  repetitions: 3,
  nextReviewDate: daysAgo(1).toISOString(),
  lastReviewDate: daysAgo(5).toISOString(),
};

function note(id: string, title: string, fields: Record<string, unknown> = {}) {
  return createDocument(db, { id, userId: user.id, contentType: 'note', title, content: '', reviewData: dueReview, ...fields });
}

function reviewed(noteId: string, rating: ReviewRating, days: number, exercise: Exercise) {
  createDocument(db, reviewDocument(user.id, noteId, rating, daysAgo(days), exercise));
}

/** Rated Easy on each of the two days before, so its next exercise is on one of its connections. */
function knownWell(noteId: string) {
  reviewed(noteId, 'Easy', 3, { kind: 'recall' });
  reviewed(noteId, 'Easy', 2, { kind: 'explain' });
}

/** A connection as AI makes it on the server, synced down. */
function synced(fields: Parameters<typeof connection>[1]) {
  const doc = { ...connection(user.id, { madeBy: 'ai', ...fields }), createdAt: 1000, updatedAt: 1000, _deleted: false };
  storePull(db, user.id, [{ ...doc, serverEtag: `"${doc.id}"` }], { token: `pulled-${doc.id}` });
  return doc;
}

async function startSession() {
  await renderRouter('./src/app', { initialUrl: '/' });
  await fireEvent.press(screen.getByRole('tab', { name: 'Revise' }));
  await fireEvent.press(screen.getByRole('button', { name: /^Start/ }));
}

const card = () => screen.getByTestId('revision-card');
const reviewOf = (noteId: string) => getDocument(db, user.id, `review-${noteId}-${localDate(now)}`);

test('a note last asked to recall is asked to explain it in its own words, then shows the note to compare', async () => {
  note('golgi', 'Golgi apparatus', { content: 'Packages proteins into vesicles.' });
  reviewed('golgi', 'Hard', 2, { kind: 'recall' });

  await startSession();

  expect(within(card()).getByText('Explain')).toBeVisible();
  expect(screen.getByRole('header', { name: 'Golgi apparatus' })).toBeVisible();
  expect(screen.getByText('Explain it in your own words, aloud or in your head, then show the note to compare.')).toBeVisible();
  expect(screen.queryByText('Packages proteins into vesicles.')).toBeNull();

  await fireEvent.press(screen.getByRole('button', { name: 'Show note' }));

  expect(screen.getByText('Your note')).toBeVisible();
  expect(screen.getByText('Packages proteins into vesicles.')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: /^Easy/ }));
  expect(reviewOf('golgi')).toMatchObject({ exercise: 'explain', connectionId: null });
});

test('a note whose flashcard was asked last is asked another way, and the review records that way', async () => {
  note('atp', 'ATP synthase', { flashcard: { front: 'What makes ATP?', back: 'ATP synthase' } });
  reviewed('atp', 'Hard', 2, { kind: 'flashcard' });

  await startSession();

  expect(screen.queryByText('What makes ATP?')).toBeNull();
  expect(within(card()).getByText('Note')).toBeVisible();
  expect(screen.getByRole('header', { name: 'ATP synthase' })).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Show note' }));
  await fireEvent.press(screen.getByRole('button', { name: /^Hard/ }));

  expect(reviewOf('atp')).toMatchObject({ exercise: 'recall', connectionId: null });
});

test('a note known well is asked through its connection with no network: the neighbour and its question, then the note and why they connect', async () => {
  const due = note('spaced', 'Spaced repetition', { content: 'Reviews timed just before you would forget.' });
  note('curve', 'Forgetting curve', { reviewData: { ...dueReview, nextReviewDate: '2026-04-01T09:00:00.000Z' } });
  const link = synced({
    fromNoteId: 'curve',
    toNoteId: 'spaced',
    relation: 'causes',
    reason: 'Spaced repetition was devised to flatten the forgetting curve.',
    fromQuestion: 'What does spaced repetition set out to counter?',
    toQuestion: 'The forgetting curve: what technique does it lead to?',
  });
  knownWell('spaced');
  setOffline(true);

  await startSession();

  expect(within(card()).getByText('Relate')).toBeVisible();
  expect(screen.getByText('The forgetting curve: what technique does it lead to?')).toBeVisible();
  expect(within(card()).getAllByText(/forgetting curve/i)).toHaveLength(1);
  expect(screen.queryByText('Spaced repetition')).toBeNull();
  expect(screen.queryByText('What does spaced repetition set out to counter?')).toBeNull();

  await fireEvent.press(screen.getByRole('button', { name: 'Show answer' }));

  expect(screen.getByText('Your note')).toBeVisible();
  expect(screen.getByRole('header', { name: 'Spaced repetition' })).toBeVisible();
  expect(screen.getByText('Reviews timed just before you would forget.')).toBeVisible();
  expect(screen.getByText('Why they connect')).toBeVisible();
  expect(screen.getByText('Spaced repetition was devised to flatten the forgetting curve.')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: /^Easy/ }));

  expect(screen.getByRole('header', { name: 'Session complete' })).toBeVisible();
  expect(getDocument(db, user.id, 'spaced')?.reviewData).toEqual(rateNote(due.reviewData, 'Easy', schedulingSettings(), now));
  expect(getDocument(db, user.id, 'curve')?.reviewData).toEqual({ ...dueReview, nextReviewDate: '2026-04-01T09:00:00.000Z' });
  expect(reviewOf('spaced')).toMatchObject({ exercise: 'relate', connectionId: link.id });
  expect(reviewOf('curve')).toBeUndefined();
  // The only requests are the sync's tries to push the rating, which fail offline.
  expect(network.requests.filter((request) => !request.url.pathname.endsWith('/sync/push'))).toEqual([]);
});

test('a question that doesn’t name the neighbour comes under the neighbour’s title', async () => {
  note('spaced', 'Spaced repetition');
  note('curve', 'Forgetting curve', { reviewData: { ...dueReview, nextReviewDate: '2026-04-01T09:00:00.000Z' } });
  synced({ fromNoteId: 'curve', toNoteId: 'spaced', relation: 'causes', toQuestion: 'What technique does it lead to?' });
  knownWell('spaced');

  await startSession();

  expect(within(card()).getByText('Forgetting curve')).toBeVisible();
  expect(screen.getByText('What technique does it lead to?')).toBeVisible();
});

test('a connection with no question for the due note’s end asks it in words for its type and direction', async () => {
  note('krebs', 'Krebs cycle');
  note('respiration', 'Cellular respiration', { reviewData: { ...dueReview, nextReviewDate: '2026-04-01T09:00:00.000Z' } });
  synced({ fromNoteId: 'krebs', toNoteId: 'respiration', relation: 'partOf', toQuestion: 'What is the Krebs cycle part of?' });
  knownWell('krebs');

  await startSession();

  expect(screen.getByText('What is part of Cellular respiration?')).toBeVisible();
  expect(screen.queryByText('Krebs cycle')).toBeNull();
});

test('a connection a person made is asked before AI has filled it in, by the plain wording', async () => {
  note('krebs', 'Krebs cycle');
  note('respiration', 'Cellular respiration', { reviewData: { ...dueReview, nextReviewDate: '2026-04-01T09:00:00.000Z' } });
  synced({ fromNoteId: 'krebs', toNoteId: 'respiration', madeBy: 'person' });
  knownWell('krebs');

  await startSession();

  expect(screen.getByText('What connects to Cellular respiration?')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Show answer' }));
  expect(screen.getByRole('header', { name: 'Krebs cycle' })).toBeVisible();
});

test('a note known well with no connections, as while the graph is off, is asked on its own', async () => {
  note('golgi', 'Golgi apparatus');
  knownWell('golgi');

  await startSession();

  expect(within(card()).getByText('Note')).toBeVisible();
  expect(screen.getByRole('header', { name: 'Golgi apparatus' })).toBeVisible();
});

test('Edit note on a card asked through a connection edits the due note, and the card still asks the question', async () => {
  note('spaced', 'Spaced repetition', { content: 'Reviews timed just before you would forget.' });
  note('curve', 'Forgetting curve', { reviewData: { ...dueReview, nextReviewDate: '2026-04-01T09:00:00.000Z' } });
  synced({ fromNoteId: 'curve', toNoteId: 'spaced', relation: 'causes' });
  knownWell('spaced');

  await startSession();
  await fireEvent.press(screen.getByRole('button', { name: 'Edit note' }));
  await editorPage();
  expect(screen.getByLabelText('Title')).toHaveDisplayValue('Spaced repetition');
  expect(editorText()).toBe('Reviews timed just before you would forget.');
  await fireEvent.changeText(screen.getByLabelText('Title'), 'Spacing effect');
  const save = screen.getByRole('button', { name: 'Save' });
  await waitFor(() => expect(save).toBeEnabled());
  await fireEvent.press(save);

  await waitFor(() => expect(screen.getByText('What does Forgetting curve lead to?')).toBeVisible());
  expect(screen.queryByText('Spacing effect')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Show answer' }));
  expect(screen.getByRole('header', { name: 'Spacing effect' })).toBeVisible();
  expect(getDocument(db, user.id, 'spaced')?.title).toBe('Spacing effect');
});

test('a card asked through a connection, shown as a note from its menu, can be asked through the connection again', async () => {
  note('spaced', 'Spaced repetition');
  note('curve', 'Forgetting curve', { reviewData: { ...dueReview, nextReviewDate: '2026-04-01T09:00:00.000Z' } });
  const link = synced({ fromNoteId: 'curve', toNoteId: 'spaced', relation: 'causes' });
  knownWell('spaced');

  await startSession();
  await fireEvent.press(screen.getByRole('button', { name: 'More options' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Show as note' }));
  expect(screen.getByRole('header', { name: 'Spaced repetition' })).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'More options' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Show as relate' }));

  expect(screen.getByText('What does Forgetting curve lead to?')).toBeVisible();
  expect(screen.queryByText('Spaced repetition')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Show answer' }));
  await fireEvent.press(screen.getByRole('button', { name: /^Hard/ }));
  expect(reviewOf('spaced')).toMatchObject({ exercise: 'relate', connectionId: link.id });
});
