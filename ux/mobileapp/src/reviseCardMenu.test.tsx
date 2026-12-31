import type { ContentDocument } from '@memorylab/core';
import { createDocument, getDocument, updateDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { sql } from 'drizzle-orm';

import { openAppDatabase } from './storage/appDatabase';
import { contentChanged } from './storage/useContent';
import { editorPage } from './test/editorPage';
import { user } from './test/fakes';
import { act, fireEvent, renderRouter, screen, waitFor } from './test/router';
import { signedIn } from './test/signedIn';

const now = new Date('2026-03-01T09:00:00.000Z');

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

const reviewData = {
  easeFactor: 2.3,
  interval: 4,
  repetitions: 3,
  nextReviewDate: '2026-02-27T09:00:00.000Z',
  lastReviewDate: '2026-02-23T09:00:00.000Z',
};

function note(id: string, title: string, fields: Record<string, unknown> = {}) {
  return createDocument(db, { id, userId: user.id, contentType: 'note', title, content: '', reviewData, ...fields });
}

// Krebs comes up first, as it has been due longer.
function twoNotes(first: Record<string, unknown> = {}) {
  note('krebs', 'Krebs cycle', { flashcard: { front: 'Where does it run?', back: 'The matrix' }, ...first });
  note('golgi', 'Golgi', {
    flashcard: { front: 'What packages proteins?', back: 'The Golgi' },
    reviewData: { ...reviewData, nextReviewDate: '2026-02-28T09:00:00.000Z' },
  });
}

const stored = (id: string): ContentDocument | undefined => getDocument(db, user.id, id);
const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));

async function startSession() {
  await renderRouter('./src/app', { initialUrl: '/' });
  await fireEvent.press(screen.getByRole('tab', { name: 'Revise' }));
  await press(/^Start/);
}

async function openNote() {
  await press('More options');
  await press('Open note');
}

test('Open note on a card opens its note, and closing it returns to the same card, still unrated', async () => {
  twoNotes();
  await startSession();

  await openNote();

  expect(screen).toHavePathname('/note/krebs');
  expect(screen.getByLabelText('Title')).toHaveDisplayValue('Krebs cycle');
  await press('Close');
  expect(screen).toHavePathname('/revision');
  expect(screen.getByText('Card 1 of 2')).toBeVisible();
  expect(screen.getByText('Where does it run?')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Archive' })).toBeNull();
  expect(stored('krebs')?.reviewData).toEqual(reviewData);
});

test('the menu is there once the answer shows, and opening the note keeps it showing', async () => {
  twoNotes();
  await startSession();
  await press('Show answer');

  await openNote();
  await press('Close');

  expect(screen.getByText('The matrix')).toBeVisible();
  await press(/^Easy/);
  expect(screen.getByText('Card 2 of 2')).toBeVisible();
  expect(stored('krebs')?.reviewData).not.toEqual(reviewData);
});

test('a note changed while it was open comes back changed, on its card', async () => {
  twoNotes({ content: 'It turns acetyl groups into carbon dioxide.' });
  await startSession();
  await openNote();
  await editorPage();

  await fireEvent.changeText(screen.getByLabelText('Title'), 'Citric acid cycle');
  await press('Save');

  await waitFor(() => expect(screen).toHavePathname('/revision'));
  await press('Show answer');
  expect(screen.getByText('Citric acid cycle')).toBeVisible();
});

test('a card taken off its note while that was open is asked as the note, not the card', async () => {
  twoNotes({ flashcard: undefined, cloze: { title: '', text: 'It runs in the {{matrix}}', answers: ['matrix'] } });
  await startSession();
  expect(screen.getByRole('button', { name: 'Reveal answers' })).toBeVisible();
  await press('Reveal answers');
  await openNote();

  updateDocument(db, user.id, 'krebs', { cloze: undefined });
  await act(async () => contentChanged());
  await press('Close');

  expect(screen.getByText('Card 1 of 2')).toBeVisible();
  expect(screen.getByRole('header', { name: 'Krebs cycle' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Show note' })).toBeVisible();
});

test.each([
  ['archived', 'Archive note'],
  ['taken out of revision', 'Stop revising'],
])('a note %s while it was open leaves the session', async (_, action) => {
  twoNotes();
  await startSession();
  await openNote();

  await press(action);
  if (action === 'Stop revising') await press('Close');

  await waitFor(() => expect(screen).toHavePathname('/revision'));
  expect(screen.getByText('Card 1 of 1')).toBeVisible();
  expect(screen.getByText('What packages proteins?')).toBeVisible();
});

test('a note taken out of revision and put back while it was open can still be rated', async () => {
  note('krebs', 'Krebs cycle');
  await startSession();
  await openNote();
  await press('Stop revising');
  await press('Resume revising');
  await press('Close');

  expect(screen.getByText('Card 1 of 1')).toBeVisible();
  await press('Show note');
  await press(/^Easy/);

  expect(screen.getByRole('header', { name: 'Session complete' })).toBeVisible();
  expect(stored('krebs')?.reviewData.lastReviewDate).toBe(now.toISOString());
});

test.each([
  ['in a session', startSession],
  ['from search', () => renderRouter('./src/app', { initialUrl: '/revision?note=krebs&card=flashcard' })],
])('a card %s shown as a kind its note then loses starts afresh as another, with its answer hidden', async (_, start) => {
  twoNotes({ cloze: { title: '', text: 'It runs in the {{matrix}}', answers: ['matrix'] } });
  await start();
  await press('More options');
  await press('Show as cloze');
  await press('Reveal answers');
  await openNote();

  updateDocument(db, user.id, 'krebs', { cloze: undefined });
  await act(async () => contentChanged());
  await press('Close');

  expect(screen.getByText('Where does it run?')).toBeVisible();
  expect(screen.queryByText('The matrix')).toBeNull();
  expect(screen.getByRole('button', { name: 'Show answer' })).toBeVisible();
  expect(screen.queryByRole('button', { name: /^Easy/ })).toBeNull();
});

test.each(['before', 'after'])('Archive, %s the answer shows, archives the note and takes its card out of the session', async (when) => {
  twoNotes();
  await startSession();
  if (when === 'after') await press('Show answer');

  await press('More options');
  await press('Archive');

  expect(stored('krebs')).toMatchObject({ isArchived: true, reviewData });
  expect(screen.getByText('Card 1 of 1')).toBeVisible();
  expect(screen.getByText('What packages proteins?')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Show answer' })).toBeVisible();
});

test('archiving that fails says so and keeps the card, and works on the next press', async () => {
  twoNotes();
  await startSession();
  db.run(sql`create trigger full_disk before update on content begin select raise(fail, 'database or disk is full'); end`);
  await press('More options');

  await press('Archive');

  expect(screen.getByRole('alert')).toHaveTextContent('Memory Lab couldn’t archive this note. Try again.');
  expect(screen.getByText('Card 1 of 2')).toBeVisible();
  db.run(sql`drop trigger full_disk`);
  await press('Archive');
  expect(screen.getByText('Card 1 of 1')).toBeVisible();
});

test('a note archived on another device takes its card out of the session', async () => {
  twoNotes();
  await startSession();

  updateDocument(db, user.id, 'krebs', { isArchived: true });
  await act(async () => contentChanged());

  expect(screen.getByText('Card 1 of 1')).toBeVisible();
  expect(screen.getByText('What packages proteins?')).toBeVisible();
});

test('a card opened from search goes back there once its note is archived, from its menu or from the note', async () => {
  note('krebs', 'Krebs cycle', { flashcard: { front: 'Where does the Krebs cycle run?', back: 'The matrix' } });
  note('two', 'Krebs again', { flashcard: { front: 'Who was Krebs?', back: 'A biochemist' } });
  await renderRouter('./src/app', { initialUrl: '/search' });
  await fireEvent.changeText(screen.getByLabelText('Search notes'), 'krebs');
  await act(() => jest.advanceTimersByTimeAsync(300));
  await fireEvent.press(screen.getByRole('link', { name: 'Flashcard: Where does the Krebs cycle run?' }));
  await press('More options');

  await press('Archive');

  expect(screen).toHavePathname('/search');
  await fireEvent.press(screen.getByRole('link', { name: 'Flashcard: Who was Krebs?' }));
  await openNote();
  await press('Archive note');
  await waitFor(() => expect(screen).toHavePathname('/search'));
  expect(stored('two')).toMatchObject({ isArchived: true });
});
