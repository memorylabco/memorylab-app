import { rateNote, schedulingSettings, type ContentDocument } from '@memorylab/core';
import { createDocument, documentsToPush, getDocument, updateDocument, type Database } from '@memorylab/storage';
import { and, eq, sql } from 'drizzle-orm';
import { act, fireEvent, renderRouter, screen, waitFor, within } from './test/router';

import { openAppDatabase } from './storage/appDatabase';
import { content } from '@memorylab/storage/schema';
import { editorPage, editorText, typeInEditor } from './test/editorPage';
import { speech, user } from './test/fakes';
import { signedIn } from './test/signedIn';

const now = new Date('2026-03-01T09:00:00.000Z');
const later = now.getTime() + 60_000;
const pulledAt = Date.parse('2026-02-20T08:00:00.000Z');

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

const reviewData = {
  easeFactor: 2.3,
  interval: 4,
  repetitions: 3,
  nextReviewDate: '2026-02-28T09:00:00.000Z',
  lastReviewDate: '2026-02-24T09:00:00.000Z',
  createdAt: '2026-01-30T09:00:00.000Z',
  updatedAt: '2026-02-24T09:00:00.000Z',
};

const flashcard = { front: 'What folds into cristae?', back: 'The inner membrane', hint: 'Not the outer one' };
const cloze = { title: 'Matrix', text: 'The {{matrix}} holds the Krebs cycle', answers: ['matrix'] };

// A due note as a pull from the server leaves it: already pushed.
function pulled(fields: Record<string, unknown> = {}): ContentDocument {
  const doc: ContentDocument = {
    id: 'n-mito',
    userId: user.id,
    contentType: 'note',
    title: 'Mitochondria',
    content: 'Two membranes, folded into cristae.',
    reviewData,
    serverEtag: '"0a00b1c2"',
    createdAt: pulledAt,
    updatedAt: pulledAt,
    _deleted: false,
    ...fields,
  };
  createDocument(db, doc);
  db.update(content)
    .set({ document: doc, pendingPush: false })
    .where(and(eq(content.userId, doc.userId), eq(content.id, doc.id)))
    .run();
  return doc;
}

const stored = () => getDocument(db, user.id, 'n-mito');
const queued = () => documentsToPush(db, user.id).map((doc) => doc.id);
const card = () => screen.getByTestId('revision-card');
const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));

async function startSession() {
  await renderRouter('./src/app', { initialUrl: '/' });
  await fireEvent.press(screen.getByRole('tab', { name: 'Revise' }));
  await press(/^Start/);
}

async function openNoteEditor() {
  await press('Edit note');
  await editorPage();
}

async function save() {
  const button = screen.getByRole('button', { name: 'Save' });
  await waitFor(() => expect(button).toBeEnabled());
  await fireEvent.press(button);
}

describe('the buttons at the top of the card', () => {
  const atTop = () => within(card()).getAllByRole('button').map((button) => button.props.accessibilityLabel ?? within(button).getByText(/./).props.children);

  test.each([
    ['a flashcard', { flashcard }, 'Show answer', 'Edit flashcard', []],
    ['a cloze', { cloze }, 'Reveal answers', 'Edit cloze', ['Hide']],
    ['a plain note', {}, 'Show note', 'Edit note', ['Hide']],
  ])('on %s, have Edit just before More options, before and after the answer shows', async (_kind, fields, reveal, edit, shown) => {
    pulled(fields);
    await startSession();

    expect(atTop()).toEqual([edit, 'More options']);
    expect(screen.getAllByRole('button', { name: edit })).toHaveLength(1);
    await press(reveal);
    expect(atTop()).toEqual([...shown, edit, 'More options']);
  });
});

describe('a flashcard', () => {
  test('Edit opens its editor, and Done shows the edited card, still waiting for an answer', async () => {
    pulled({ flashcard });
    await startSession();

    await press('Edit flashcard');
    expect(screen.getByRole('header', { name: 'Edit card' })).toBeVisible();
    expect(screen.getByLabelText('Front')).toHaveDisplayValue('What folds into cristae?');
    await fireEvent.changeText(screen.getByLabelText('Front'), 'What folds into cristae, and why?');
    await press('Done');

    expect(within(card()).getByText('What folds into cristae, and why?')).toBeVisible();
    expect(screen.queryByText('What folds into cristae?')).toBeNull();
    expect(screen.getByText('Card 1 of 1')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Show answer' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Easy/ })).toBeNull();
  });

  test('a saved edit is queued for the next sync, and leaves the review data, so when the note is next due', async () => {
    const before = pulled({ flashcard });
    await startSession();
    jest.setSystemTime(later);

    await press('Edit flashcard');
    await fireEvent.changeText(screen.getByLabelText('Back'), 'The inner one');
    await press('Done');

    expect(stored()).toEqual({ ...before, flashcard: { ...flashcard, back: 'The inner one' }, updatedAt: later });
    expect(queued()).toEqual(['n-mito']);
  });

  test('Easy after an edit stores the review on top of the edit, and counts one review', async () => {
    const before = pulled({ flashcard });
    await startSession();

    await press('Edit flashcard');
    await fireEvent.changeText(screen.getByLabelText('Front'), 'Where are the cristae?');
    await press('Done');
    jest.setSystemTime(later);
    await press('Show answer');
    await press(/^Easy/);

    expect(screen.getByRole('header', { name: 'Session complete' })).toBeVisible();
    expect(within(screen.getByLabelText('Reviewed')).getByText('1')).toBeVisible();
    expect(stored()).toEqual({
      ...before,
      flashcard: { ...flashcard, front: 'Where are the cristae?' },
      reviewData: rateNote(reviewData, 'Easy', schedulingSettings(), new Date(later)),
      updatedAt: later,
      lastEdit: expect.anything(),
    });
  });

  test('Easy after an edit, on a note another device reviewed since it was shown, leaves that review as it is', async () => {
    pulled({ flashcard });
    await startSession();
    const elsewhere = { ...reviewData, interval: 9, nextReviewDate: '2026-03-10T09:00:00.000Z' };
    updateDocument(db, user.id, 'n-mito', { reviewData: elsewhere });

    await press('Edit flashcard');
    await fireEvent.changeText(screen.getByLabelText('Front'), 'Where are the cristae?');
    await press('Done');
    await press('Show answer');
    await press(/^Easy/);

    expect(within(screen.getByLabelText('Reviewed')).getByText('0')).toBeVisible();
    expect(stored()?.reviewData).toEqual(elsewhere);
  });

  test('Discard leaves the card and the stored note as they were', async () => {
    const before = pulled({ flashcard });
    await startSession();

    await press('Edit flashcard');
    await fireEvent.changeText(screen.getByLabelText('Front'), 'Changed my mind');
    await press('Discard');

    expect(within(card()).getByText('What folds into cristae?')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Show answer' })).toBeVisible();
    expect(stored()).toEqual(before);
    expect(queued()).toEqual([]);
  });

  test('Edit on an answered card edits it and returns to the answer still shown', async () => {
    pulled({ flashcard });
    await startSession();
    await press('Show answer');

    await fireEvent.press(within(card()).getByRole('button', { name: 'Edit flashcard' }));
    expect(screen.getByLabelText('Back')).toHaveDisplayValue('The inner membrane');
    await fireEvent.changeText(screen.getByLabelText('Back'), 'The inner one');
    await press('Done');

    expect(within(card()).getByText('The inner one')).toBeVisible();
    expect(screen.getByRole('button', { name: /^Hard/ })).toBeVisible();
    expect(screen.getByRole('button', { name: /^Easy/ })).toBeVisible();
  });

  test('its editor offers neither Remove card nor Redraft', async () => {
    pulled({ content: 'Mitochondria have two membranes, the inner one folded into cristae.', flashcard });
    await startSession();

    await press('Edit flashcard');

    expect(screen.getByLabelText('Front')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Remove card' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Redraft' })).toBeNull();
  });

  test('an edit that fails to save says so, keeps the editor open, and saves on the next try', async () => {
    pulled({ flashcard });
    await startSession();
    db.run(sql`create trigger full_disk before update on content begin select raise(fail, 'database or disk is full'); end`);

    await press('Edit flashcard');
    await fireEvent.changeText(screen.getByLabelText('Back'), 'The inner one');
    await press('Done');

    expect(screen.getByRole('alert')).toHaveTextContent('Memory Lab couldn’t save this card. Try again.');
    expect(screen.getByLabelText('Back')).toHaveDisplayValue('The inner one');
    db.run(sql`drop trigger full_disk`);
    await press('Done');
    await press('Show answer');

    expect(within(card()).getByText('The inner one')).toBeVisible();
    expect(stored()?.flashcard).toEqual({ ...flashcard, back: 'The inner one' });
  });

  test('dictation in its editor writes into the field being edited', async () => {
    pulled({ flashcard });
    await startSession();

    await press('Edit flashcard');
    await fireEvent(screen.getByLabelText('Back'), 'focus');
    await press('Dictate');
    await waitFor(() => expect(speech.listening).toBe(true));
    await act(async () => speech.say('in the matrix'));
    await press('Stop');
    await press('Done');
    await press('Show answer');

    expect(within(card()).getByText('The inner membrane in the matrix')).toBeVisible();
    expect(stored()?.flashcard).toEqual({ ...flashcard, back: 'The inner membrane in the matrix' });
  });
});

describe('a cloze', () => {
  test('Edit opens its editor, and Done stores the cloze in the web’s shape', async () => {
    pulled({ cloze });
    await startSession();

    await press('Edit cloze');
    expect(screen.getByLabelText('Cloze text')).toHaveDisplayValue('The {{matrix}} holds the Krebs cycle');
    await fireEvent.changeText(screen.getByLabelText('Cloze text'), 'The {{matrix}} holds the {{Krebs cycle}}');
    await press('Done');

    expect(screen.getByText('Recall both blanks, then reveal.')).toBeVisible();
    expect(stored()?.cloze).toEqual({ title: 'Matrix', text: 'The {{matrix}} holds the {{Krebs cycle}}', answers: ['matrix', 'Krebs cycle'] });
    await press('Reveal answers');
    expect(within(card()).getByText('Krebs cycle')).toBeVisible();
  });

  test('Edit on an answered cloze edits it and returns to its answers still shown', async () => {
    pulled({ cloze });
    await startSession();
    await press('Reveal answers');

    await fireEvent.press(within(card()).getByRole('button', { name: 'Edit cloze' }));
    await fireEvent.changeText(screen.getByLabelText('Title (optional)'), 'The matrix');
    await press('Done');

    expect(within(card()).getByText('The matrix')).toBeVisible();
    expect(screen.getByText('Blank revealed.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Hide' })).toBeVisible();
    expect(screen.getByRole('button', { name: /^Easy/ })).toBeVisible();
  });

  test('a card opened from search can be edited, and answering it goes back to search', async () => {
    pulled({ cloze });
    await renderRouter('./src/app', { initialUrl: '/search' });
    await fireEvent.changeText(screen.getByLabelText('Search notes'), 'krebs');
    await fireEvent.press(await screen.findByRole('link', { name: /^Cloze/ }));

    await press('Edit cloze');
    await fireEvent.changeText(screen.getByLabelText('Cloze text'), 'The {{matrix}} holds the {{Krebs cycle}}');
    await press('Done');
    expect(screen.getByText('Recall both blanks, then reveal.')).toBeVisible();
    await press('Reveal answers');
    await press(/^Easy/);

    expect(screen).toHavePathname('/search');
    expect(stored()).toMatchObject({
      cloze: { text: 'The {{matrix}} holds the {{Krebs cycle}}', answers: ['matrix', 'Krebs cycle'] },
      reviewData: rateNote(reviewData, 'Easy', schedulingSettings(), new Date()),
    });
  });
});

describe('a plain note', () => {
  test('Edit opens its title and text, and Save shows them, still waiting for an answer', async () => {
    const before = pulled();
    await startSession();

    await openNoteEditor();
    expect(screen.getByLabelText('Title')).toHaveDisplayValue('Mitochondria');
    expect(editorText()).toBe('Two membranes, folded into cristae.');
    await fireEvent.changeText(screen.getByLabelText('Title'), 'Mitochondria, the powerhouse');
    await typeInEditor('Two membranes and a matrix.');
    await save();

    await waitFor(() => expect(screen.getByRole('header', { name: 'Mitochondria, the powerhouse' })).toBeVisible());
    expect(screen.queryByRole('button', { name: /^Easy/ })).toBeNull();
    await press('Show note');
    expect(within(card()).getByText('Two membranes and a matrix.')).toBeVisible();
    expect(stored()).toEqual({
      ...before,
      title: 'Mitochondria, the powerhouse',
      content: 'Two membranes and a matrix.',
      updatedAt: expect.any(Number),
    });
    expect(stored()!.updatedAt).toBeGreaterThan(pulledAt);
    expect(queued()).toEqual(['n-mito']);
  });

  test('Cancel after the note was shown returns to it still shown, and leaves it as it was', async () => {
    const before = pulled();
    await startSession();
    await press('Show note');

    await fireEvent.press(within(card()).getByRole('button', { name: 'Edit note' }));
    await editorPage();
    await fireEvent.changeText(screen.getByLabelText('Title'), 'Changed my mind');
    await typeInEditor('Something else');
    await press('Cancel');
    await press('Discard');

    expect(screen.getByRole('header', { name: 'Mitochondria' })).toBeVisible();
    expect(within(card()).getByText('Two membranes, folded into cristae.')).toBeVisible();
    expect(screen.getByRole('button', { name: /^Easy/ })).toBeVisible();
    expect(stored()).toEqual(before);
    expect(queued()).toEqual([]);
  });

  test('Save stays off while the note has no text', async () => {
    pulled();
    await startSession();

    await openNoteEditor();
    await typeInEditor('');

    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled());
  });

  test('dictation in its editor writes into the note', async () => {
    pulled();
    await startSession();

    await openNoteEditor();
    await typeInEditor('Two membranes');
    await press('Dictate');
    await waitFor(() => expect(speech.listening).toBe(true));
    await act(async () => speech.say('and a matrix.'));
    await press('Stop');
    await save();

    await waitFor(() => expect(stored()?.content).toBe('Two membranes and a matrix.'));
  });

  test('an edit that fails to save says so, keeps the editor open, and saves on the next try', async () => {
    pulled();
    await startSession();
    db.run(sql`create trigger full_disk before update on content begin select raise(fail, 'database or disk is full'); end`);

    await openNoteEditor();
    await fireEvent.changeText(screen.getByLabelText('Title'), 'Mitochondria, the powerhouse');
    await save();

    expect(await screen.findByRole('alert')).toHaveTextContent('Memory Lab couldn’t save this note. Try again.');
    expect(screen.getByLabelText('Title')).toHaveDisplayValue('Mitochondria, the powerhouse');
    db.run(sql`drop trigger full_disk`);
    await save();
    await waitFor(() => expect(stored()?.title).toBe('Mitochondria, the powerhouse'));
  });

  test('a title edited while a note with a flashcard is shown as a note shows on the flashcard too', async () => {
    pulled({ flashcard });
    await startSession();
    await press('More options');
    await press('Show as note');

    await openNoteEditor();
    await fireEvent.changeText(screen.getByLabelText('Title'), 'Mitochondria, the powerhouse');
    await save();
    await waitFor(() => expect(screen.getByRole('header', { name: 'Mitochondria, the powerhouse' })).toBeVisible());
    await press('More options');
    await press('Show as flashcard');
    await press('Show answer');

    expect(screen.getByTestId('note-title')).toHaveTextContent('Mitochondria, the powerhouse');
  });
});
