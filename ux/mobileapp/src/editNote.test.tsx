import type { ContentDocument } from '@memorylab/core';
import { createDocument, documentsToPush, type Database } from '@memorylab/storage';
import { and, eq, sql } from 'drizzle-orm';
import { fireEvent, renderRouter, screen, waitFor } from './test/router';

import { openAppDatabase } from './storage/appDatabase';
import { content } from '@memorylab/storage/schema';
import { editorPage, editorText, typeInEditor } from './test/editorPage';
import { user } from './test/fakes';
import { signedIn } from './test/signedIn';

let db: Database;

beforeEach(async () => {
  db = await openAppDatabase();
  db.run(sql`drop trigger if exists full_disk`);
  db.delete(content).run();
  await signedIn();
});

const pulledAt = Date.parse('2026-01-05T08:00:00.000Z');

const reviewData = {
  easeFactor: 2.36,
  interval: 6,
  repetitions: 2,
  nextReviewDate: '2026-01-11T08:00:00.000Z',
  lastReviewDate: '2026-01-05T08:00:00.000Z',
  createdAt: '2025-12-20T08:00:00.000Z',
  updatedAt: '2026-01-05T08:00:00.000Z',
};

// A note as a pull from the server leaves it: already pushed, with fields the form never shows.
const mitochondria = {
  id: 'n-mito',
  userId: user.id,
  contentType: 'note',
  title: 'Mitochondria',
  content: 'Two membranes, folded into cristae.',
  tags: ['organelles'],
  topicId: 'd-cell',
  flashcard: { front: 'What folds into cristae?', back: 'The inner membrane', hint: 'Not the outer one' },
  cloze: { title: 'Matrix', text: 'The {{matrix}} holds the Krebs cycle', answers: ['matrix'] },
  reviewData,
  serverEtag: '"0a00b1c2-0000-0000-0000-000000000000"',
  links: [{ id: 'n-ribo', title: 'Ribosomes' }],
  aiEnriched: true,
  noteContentType: 1,
  lastPracticedDate: '2026-01-04T08:00:00.000Z',
  createdAt: Date.parse('2025-12-20T08:00:00.000Z'),
  updatedAt: pulledAt,
  _deleted: false,
};

function pulled(doc: ContentDocument) {
  createDocument(db, doc);
  db.update(content)
    .set({ document: doc, pendingPush: false })
    .where(and(eq(content.userId, doc.userId), eq(content.id, doc.id)))
    .run();
}

function seed() {
  createDocument(db, { id: 'd-cell', userId: user.id, contentType: 'deck', title: 'Cell Biology' });
  createDocument(db, { id: 'd-gen', userId: user.id, contentType: 'deck', title: 'Genetics' });
  pulled(mitochondria);
}

// Deleted documents stay in storage, so this reads past the queries that hide them.
function storedNote(id = 'n-mito', userId = user.id) {
  return db
    .select({ document: content.document })
    .from(content)
    .where(and(eq(content.userId, userId), eq(content.id, id)))
    .get()?.document;
}

async function openNote(id = 'n-mito') {
  await renderRouter('./src/app', { initialUrl: `/note/${id}` });
  await editorPage();
}

async function save() {
  const button = screen.getByRole('button', { name: 'Save' });
  await waitFor(() => expect(button).toBeEnabled(), { timeout: 5000 });
  await fireEvent.press(button);
}

test('an opened note shows its deck, title, content, tags and cards in the editor', async () => {
  seed();

  await openNote();

  expect(screen.getByLabelText('Title')).toHaveDisplayValue('Mitochondria');
  expect(screen.getByRole('button', { name: 'Deck: Cell Biology' })).toBeVisible();
  expect(editorText()).toBe('Two membranes, folded into cristae.');
  expect(screen.getByText('#organelles')).toBeVisible();
  expect(screen.getByText('What folds into cristae?')).toBeVisible();
  expect(screen.getByText('The {{matrix}} holds the Krebs cycle')).toBeVisible();
});

test('a saved title keeps every other field of the note, moves updatedAt and marks the note for the next push', async () => {
  seed();
  await openNote();

  await fireEvent.changeText(screen.getByLabelText('Title'), 'Mitochondria, the powerhouse');
  await save();

  await waitFor(() => expect(storedNote()?.title).toBe('Mitochondria, the powerhouse'));
  expect(storedNote()).toEqual({ ...mitochondria, title: 'Mitochondria, the powerhouse', updatedAt: expect.any(Number) });
  expect(storedNote()!.updatedAt).toBeGreaterThan(pulledAt);
  expect(documentsToPush(db, user.id).map((doc) => doc.id)).toContain('n-mito');
});

test('saved content is the markdown typed in the editor', async () => {
  seed();
  await openNote();

  await typeInEditor('Two membranes and a matrix.');
  await save();

  await waitFor(() => expect(storedNote()?.content).toBe('Two membranes and a matrix.'));
});

test('an edited flashcard and cloze are stored in the web’s shapes', async () => {
  seed();
  await openNote();

  await fireEvent.press(screen.getByRole('button', { name: 'Edit flashcard' }));
  await fireEvent.changeText(screen.getByLabelText('Back'), 'The inner one');
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Edit cloze' }));
  await fireEvent.changeText(screen.getByLabelText('Cloze text'), 'The {{matrix}} holds the {{Krebs cycle}}');
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await save();

  await waitFor(() => expect(storedNote()?.flashcard?.back).toBe('The inner one'));
  expect(storedNote()).toMatchObject({
    flashcard: { front: 'What folds into cristae?', back: 'The inner one', hint: 'Not the outer one' },
    cloze: { title: 'Matrix', text: 'The {{matrix}} holds the {{Krebs cycle}}', answers: ['matrix', 'Krebs cycle'] },
    reviewData,
  });
});

test('a removed card is gone from the saved note', async () => {
  seed();
  await openNote();

  await fireEvent.press(screen.getByRole('button', { name: 'Edit flashcard' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Remove card' }));
  await save();

  await waitFor(() => expect(storedNote()).not.toHaveProperty('flashcard'));
  expect(storedNote()).toHaveProperty('cloze');
});

test('a note moved to another deck leaves its old deck and shows in the new one', async () => {
  seed();
  await renderRouter('./src/app', { initialUrl: '/deck/d-cell' });
  await fireEvent.press(screen.getByRole('link', { name: 'Mitochondria' }));
  await editorPage();

  await fireEvent.press(screen.getByRole('button', { name: 'Deck: Cell Biology' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Genetics' }));
  await save();

  await waitFor(() => expect(screen).toHavePathname('/deck/d-cell'));
  expect(screen.queryByRole('link', { name: 'Mitochondria' })).toBeNull();
  expect(storedNote()).toMatchObject({ topicId: 'd-gen', reviewData });
});

test('a note in an archived deck shows that deck, offers no other archived deck, and stays in it when saved', async () => {
  createDocument(db, { id: 'd-gen', userId: user.id, contentType: 'deck', title: 'Genetics' });
  createDocument(db, { id: 'd-old', userId: user.id, contentType: 'deck', title: 'Old course', isArchived: true });
  createDocument(db, { id: 'd-older', userId: user.id, contentType: 'deck', title: 'Older course', isArchived: true });
  pulled({ ...mitochondria, topicId: 'd-old' });
  await openNote();

  expect(screen.getByRole('button', { name: 'Deck: Old course' })).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Deck: Old course' }));
  expect(screen.getByRole('button', { name: 'Genetics' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Older course' })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Deck: Old course' }));
  await fireEvent.changeText(screen.getByLabelText('Title'), 'Mitochondria, the powerhouse');
  await save();

  await waitFor(() => expect(storedNote()?.title).toBe('Mitochondria, the powerhouse'));
  expect(storedNote()?.topicId).toBe('d-old');
});

test('an archived note is kept but leaves its deck', async () => {
  seed();
  await renderRouter('./src/app', { initialUrl: '/deck/d-cell' });
  await fireEvent.press(screen.getByRole('link', { name: 'Mitochondria' }));
  await editorPage();

  await fireEvent.press(screen.getByRole('button', { name: 'Archive note' }));

  await waitFor(() => expect(screen).toHavePathname('/deck/d-cell'));
  expect(screen.queryByRole('link', { name: 'Mitochondria' })).toBeNull();
  expect(storedNote()).toEqual({ ...mitochondria, isArchived: true, updatedAt: expect.any(Number), lastEdit: expect.anything() });
  expect(documentsToPush(db, user.id).map((doc) => doc.id)).toContain('n-mito');
});

test('a note archived from search is still found there, marked as archived', async () => {
  seed();
  await renderRouter('./src/app', { initialUrl: '/search' });
  await fireEvent.changeText(screen.getByLabelText('Search notes'), 'mito');
  await fireEvent.press(await screen.findByRole('link', { name: 'Mitochondria' }));
  await editorPage();

  await fireEvent.press(screen.getByRole('button', { name: 'Archive note' }));

  await waitFor(() => expect(screen).toHavePathname('/search'));
  expect(await screen.findByRole('link', { name: 'Mitochondria, archived' })).toHaveTextContent(/Cell Biology · Archived$/);
  expect(screen.queryByRole('link', { name: 'Mitochondria' })).toBeNull();
});

test('each tool shows whether the cursor is in its formatting', async () => {
  seed();
  pulled({ ...mitochondria, content: '## Parts\n\n- **cristae**\n\n1. *matrix*\n\n```\nATP\n```\n\nplain' });
  await openNote();
  const page = await editorPage();
  const names = ['Bold', 'Italic', 'Heading', 'Bulleted list', 'Numbered list', 'Code'];
  const on = () => names.filter((name) => screen.getByRole('button', { name }).props.accessibilityState?.selected);
  const placeCursorIn = (text: string) =>
    act(async () => {
      const walker = page.document.createTreeWalker(page.document.querySelector('.ProseMirror')!, page.NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) if (walker.currentNode.textContent === text) page.getSelection()!.collapse(walker.currentNode, 2);
    });

  for (const [text, tools] of [
    ['Parts', ['Heading']],
    ['cristae', ['Bold', 'Bulleted list']],
    ['matrix', ['Italic', 'Numbered list']],
    ['ATP', ['Code']],
    ['plain', []],
  ] as const) {
    await placeCursorIn(text);
    await waitFor(() => expect(on()).toEqual(tools));
  }
});

const { nextReviewDate: _, ...stoppedReviewData } = reviewData;

const startOfTomorrow = () => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toISOString();
};

test('stopping revision keeps the note open, and everything in it but its due date, for the next push', async () => {
  seed();
  await openNote();

  await fireEvent.press(screen.getByRole('button', { name: 'Stop revising' }));

  await waitFor(() => expect(storedNote()?.reviewData).toEqual(stoppedReviewData));
  expect(storedNote()).toEqual({ ...mitochondria, reviewData: stoppedReviewData, updatedAt: expect.any(Number), lastEdit: expect.anything() });
  expect(documentsToPush(db, user.id).map((doc) => doc.id)).toContain('n-mito');
  expect(screen).toHavePathname('/note/n-mito');
  expect(screen.getByRole('button', { name: 'Resume revising' })).toBeVisible();
});

test('a note saved after revision was stopped stays stopped', async () => {
  seed();
  await openNote();

  await fireEvent.press(screen.getByRole('button', { name: 'Stop revising' }));
  await fireEvent.changeText(screen.getByLabelText('Title'), 'Mitochondria, the powerhouse');
  await save();

  await waitFor(() => expect(storedNote()?.title).toBe('Mitochondria, the powerhouse'));
  expect(storedNote()?.reviewData).toEqual(stoppedReviewData);
});

test('a stopped note revised again is due the next local day', async () => {
  createDocument(db, { id: 'd-cell', userId: user.id, contentType: 'deck', title: 'Cell Biology' });
  pulled({ ...mitochondria, reviewData: stoppedReviewData });
  await openNote();

  await fireEvent.press(screen.getByRole('button', { name: 'Resume revising' }));

  await waitFor(() => expect(storedNote()?.reviewData).toEqual({ ...stoppedReviewData, nextReviewDate: startOfTomorrow() }));
  expect(screen.getByRole('button', { name: 'Stop revising' })).toBeVisible();
});

/** A local time `days` days from today. */
const inDays = (days: number, hour = 9) => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour).toISOString();
};
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const in60Days = new Date(inDays(60));

test.each([
  ['overdue', inDays(-3), 'Next review today'],
  ['due this evening', inDays(0, 23), 'Next review today'],
  ['due tomorrow', inDays(1), 'Next review tomorrow'],
  ['due in 12 days', inDays(12), 'Next review in 12 days'],
  ['due in 60 days', in60Days.toISOString(), new RegExp(`^Next review ${in60Days.getDate()} ${months[in60Days.getMonth()]}`)],
])('a note %s says when its next review is, to a screen reader too', async (_, nextReviewDate, said) => {
  createDocument(db, { id: 'd-cell', userId: user.id, contentType: 'deck', title: 'Cell Biology' });
  pulled({ ...mitochondria, reviewData: { ...reviewData, nextReviewDate } });
  await openNote();

  expect(screen.getByText(said)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Stop revising', value: { text: said } })).toBeVisible();
});

test('a note says it is out of revision once stopped, and when it comes back once resumed', async () => {
  seed();
  await openNote();

  await fireEvent.press(screen.getByRole('button', { name: 'Stop revising' }));
  expect(screen.getByRole('button', { name: 'Resume revising', value: { text: 'Not in revision' } })).toBeVisible();
  expect(screen.queryByText(/^Next review/)).toBeNull();

  await fireEvent.press(screen.getByRole('button', { name: 'Resume revising' }));
  expect(screen.getByText('Next review tomorrow')).toBeVisible();
});

test.each([
  ['an archived note', { note: { isArchived: true }, deck: {} }, 'Not in revision while archived'],
  ['a note in an archived deck', { note: {}, deck: { isArchived: true } }, 'Not in revision while its deck is archived'],
])('%s says it is not in revision', async (_, fields, said) => {
  createDocument(db, { id: 'd-cell', userId: user.id, contentType: 'deck', title: 'Cell Biology', ...fields.deck });
  pulled({ ...mitochondria, ...fields.note });
  await openNote();

  expect(screen.getByText(said)).toBeVisible();
  expect(screen.queryByText(/^Next review/)).toBeNull();
});

const fullDisk = sql`create trigger full_disk before update on content begin select raise(fail, 'database or disk is full'); end`;

test('stopping revision that fails to save says so, keeps the note in revision, and stops it on the next tap', async () => {
  seed();
  await openNote();
  db.run(fullDisk);

  await fireEvent.press(screen.getByRole('button', { name: 'Stop revising' }));

  expect(screen.getByRole('alert')).toHaveTextContent('Memory Lab couldn’t stop revising this note. Try again.');
  expect(storedNote()?.reviewData).toEqual(reviewData);
  db.run(sql`drop trigger full_disk`);
  await fireEvent.press(screen.getByRole('button', { name: 'Stop revising' }));

  await waitFor(() => expect(storedNote()?.reviewData).toEqual(stoppedReviewData));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByRole('button', { name: 'Resume revising' })).toBeVisible();
});

test('resuming revision that fails to save says so, keeps the note out of revision, and resumes it on the next tap', async () => {
  createDocument(db, { id: 'd-cell', userId: user.id, contentType: 'deck', title: 'Cell Biology' });
  pulled({ ...mitochondria, reviewData: stoppedReviewData });
  await openNote();
  db.run(fullDisk);

  await fireEvent.press(screen.getByRole('button', { name: 'Resume revising' }));

  expect(screen.getByRole('alert')).toHaveTextContent('Memory Lab couldn’t resume revising this note. Try again.');
  expect(storedNote()?.reviewData).toEqual(stoppedReviewData);
  db.run(sql`drop trigger full_disk`);
  await fireEvent.press(screen.getByRole('button', { name: 'Resume revising' }));

  await waitFor(() => expect(storedNote()?.reviewData).toEqual({ ...stoppedReviewData, nextReviewDate: startOfTomorrow() }));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByRole('button', { name: 'Stop revising' })).toBeVisible();
});

async function openNoteFromDeck() {
  await renderRouter('./src/app', { initialUrl: '/deck/d-cell' });
  await fireEvent.press(screen.getByRole('link', { name: 'Mitochondria' }));
  await editorPage();
}

test('archiving that fails to save says so, keeps the note open and unarchived, and archives it on the next tap', async () => {
  seed();
  await openNoteFromDeck();
  db.run(fullDisk);

  await fireEvent.press(screen.getByRole('button', { name: 'Archive note' }));

  expect(screen.getByRole('alert')).toHaveTextContent('Memory Lab couldn’t archive this note. Try again.');
  expect(screen).toHavePathname('/note/n-mito');
  expect(storedNote()).toEqual(mitochondria);
  db.run(sql`drop trigger full_disk`);
  await fireEvent.press(screen.getByRole('button', { name: 'Archive note' }));

  await waitFor(() => expect(screen).toHavePathname('/deck/d-cell'));
  expect(storedNote()).toEqual({ ...mitochondria, isArchived: true, updatedAt: expect.any(Number), lastEdit: expect.anything() });
});

test('deleting that fails to save says so, keeps the note open and stored, and deletes it on the next confirmed delete', async () => {
  seed();
  await openNoteFromDeck();
  db.run(fullDisk);

  await fireEvent.press(screen.getByRole('button', { name: 'Delete note…' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Delete note' }));

  expect(screen.queryByRole('header', { name: 'Delete “Mitochondria”?' })).toBeNull();
  expect(screen.getByRole('alert')).toHaveTextContent('Memory Lab couldn’t delete this note. Try again.');
  expect(screen).toHavePathname('/note/n-mito');
  expect(storedNote()).toEqual(mitochondria);
  db.run(sql`drop trigger full_disk`);
  await fireEvent.press(screen.getByRole('button', { name: 'Delete note…' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Delete note' }));

  await waitFor(() => expect(screen).toHavePathname('/deck/d-cell'));
  expect(storedNote()).toEqual({ ...mitochondria, _deleted: true, updatedAt: expect.any(Number), lastEdit: expect.anything() });
});

test('a deleted note is marked _deleted, as the web deletes one, and leaves its deck', async () => {
  seed();
  await renderRouter('./src/app', { initialUrl: '/deck/d-cell' });
  await fireEvent.press(screen.getByRole('link', { name: 'Mitochondria' }));
  await editorPage();

  await fireEvent.press(screen.getByRole('button', { name: 'Delete note…' }));
  expect(screen.getByRole('header', { name: 'Delete “Mitochondria”?' })).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Delete note' }));

  await waitFor(() => expect(screen).toHavePathname('/deck/d-cell'));
  expect(screen.queryByRole('link', { name: 'Mitochondria' })).toBeNull();
  expect(storedNote()).toEqual({ ...mitochondria, _deleted: true, updatedAt: expect.any(Number), lastEdit: expect.anything() });
  expect(documentsToPush(db, user.id).map((doc) => doc.id)).toContain('n-mito');
});

test('a deleted note leaves search', async () => {
  seed();
  await renderRouter('./src/app', { initialUrl: '/search' });
  await fireEvent.changeText(screen.getByLabelText('Search notes'), 'mito');
  await fireEvent.press(await screen.findByRole('link', { name: 'Mitochondria' }));
  await editorPage();

  await fireEvent.press(screen.getByRole('button', { name: 'Delete note…' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Delete note' }));

  await waitFor(() => expect(screen).toHavePathname('/search'));
  expect(screen.queryByRole('link', { name: 'Mitochondria' })).toBeNull();
});

test('cancelling a deletion keeps the note open and stored', async () => {
  seed();
  await openNote();

  await fireEvent.press(screen.getByRole('button', { name: 'Delete note…' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));

  expect(screen.getByLabelText('Title')).toHaveDisplayValue('Mitochondria');
  expect(storedNote()).toEqual(mitochondria);
});

test('closing without saving, once its changes are discarded, leaves the note as it was', async () => {
  seed();
  await openNote();

  await fireEvent.changeText(screen.getByLabelText('Title'), 'Changed my mind');
  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Discard' }));

  expect(storedNote()).toEqual(mitochondria);
});

test('another account’s note opened by its link shows no form', async () => {
  pulled({ ...mitochondria, userId: 'uid-2' });

  await renderRouter('./src/app', { initialUrl: '/note/n-mito' });

  expect(await screen.findByText('This note isn’t on this phone.')).toBeVisible();
  expect(screen.queryByLabelText('Title')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Delete note…' })).toBeNull();
});
