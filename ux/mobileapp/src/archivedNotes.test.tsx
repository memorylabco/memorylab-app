import { archiveNote, createDocument, dueNotes, getDocument, updateDocument, type Database } from '@memorylab/storage';
import { content, syncCheckpoints } from '@memorylab/storage/schema';

import { openAppDatabase } from './storage/appDatabase';
import { contentChanged } from './storage/useContent';
import { editorPage } from './test/editorPage';
import { acceptIdToken, contentServer, network, setOffline, user, type ContentServer } from './test/fakes';
import { act, fireEvent, renderRouter, screen, waitFor, within } from './test/router';
import { signedIn } from './test/signedIn';

const now = new Date('2026-03-10T09:00:00.000Z');
const yesterday = '2026-03-09T09:00:00.000Z';

let db: Database;
let server: ContentServer;

beforeEach(async () => {
  jest.useFakeTimers({ now, advanceTimers: true });
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.delete(content).run();
  db.delete(syncCheckpoints).run();
  await signedIn();
  server = network.server = contentServer();
});

afterEach(() => {
  jest.useRealTimers();
});

function deck(id: string, title: string, fields: Record<string, unknown> = {}) {
  createDocument(db, { id, userId: user.id, contentType: 'deck', title, ...fields });
}

function note(id: string, title: string, fields: Record<string, unknown> = {}, userId = user.id) {
  createDocument(db, { id, userId, contentType: 'note', title, content: 'Written.', reviewData: { nextReviewDate: yesterday }, ...fields });
}

/** Archives a note some days before today. */
function archived(id: string, daysAgo: number) {
  jest.setSystemTime(new Date(now.getTime() - daysAgo * 86_400_000));
  archiveNote(db, user.id, id);
  jest.setSystemTime(now);
}

const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const list = () => screen.getByLabelText('Archived notes');
const rows = () =>
  within(list())
    .getAllByRole('link')
    .map((row) => row.props.accessibilityLabel);

async function openArchived() {
  await renderRouter('./src/app', { initialUrl: '/decks' });
  await fireEvent.press(screen.getByRole('tab', { name: 'Archived' }));
}

test('Archived lists archived notes under the archived decks, the latest archived first, each with its deck', async () => {
  deck('d-cell', 'Cell Biology');
  deck('d-old', 'Old deck', { isArchived: true });
  note('n-loose', 'Opportunity cost');
  note('n-mito', 'Mitochondria', { topicId: 'd-cell' });
  note('n-old', 'Volcanoes', { topicId: 'd-old' });
  note('n-kept', 'Ribosomes', { topicId: 'd-cell' });
  note('n-deleted', 'Deleted');
  note('n-other', 'Someone else’s', { isArchived: true }, 'uid-2');
  archived('n-loose', 7);
  archived('n-mito', 0);
  archived('n-old', 1);
  archived('n-deleted', 0);
  updateDocument(db, user.id, 'n-deleted', { _deleted: true });
  await openArchived();

  expect(screen.getByText('Old deck')).toBeVisible();
  expect(rows()).toEqual([
    'Mitochondria, Cell Biology, Archived today',
    'Volcanoes, Old deck, Archived yesterday',
    'Opportunity cost, Ungrouped, Archived 3 Mar',
  ]);
});

test('Restore puts a note back in its deck and in revision', async () => {
  deck('d-cell', 'Cell Biology');
  note('n-mito', 'Mitochondria', { topicId: 'd-cell' });
  archived('n-mito', 1);
  await openArchived();
  expect(dueNotes(db, user.id)).toEqual([]);

  await press('Restore Mitochondria');

  expect(screen.getByRole('alert')).toHaveTextContent('Mitochondria restored to Cell Biology.');
  expect(screen.queryByRole('button', { name: 'Restore Mitochondria' })).toBeNull();
  expect(dueNotes(db, user.id).map(({ id }) => id)).toEqual(['n-mito']);
  await fireEvent.press(screen.getByRole('tab', { name: 'Active' }));
  await fireEvent.press(screen.getByRole('button', { name: /^Cell Biology/ }));
  expect(within(screen.getByTestId('deck-notes')).getByText('Mitochondria')).toBeVisible();
});

test('restoring a note in an archived deck says it won’t come up for revision until the deck is restored', async () => {
  deck('d-old', 'Old deck', { isArchived: true });
  note('n-old', 'Volcanoes', { topicId: 'd-old' });
  archived('n-old', 1);
  await openArchived();

  await press('Restore Volcanoes');

  expect(screen.getByRole('alert')).toHaveTextContent(
    'Volcanoes restored to Old deck. It won’t come up for revision until Old deck is restored.',
  );
  expect(getDocument(db, user.id, 'n-old')?.isArchived).toBe(false);
});

test('an archived note opens from the list, says it is archived, and can be restored there', async () => {
  deck('d-cell', 'Cell Biology');
  note('n-mito', 'Mitochondria', { topicId: 'd-cell' });
  archived('n-mito', 1);
  await openArchived();
  await fireEvent.press(within(list()).getByRole('link'));
  await editorPage();

  expect(screen).toHavePathname('/note/n-mito');
  expect(screen.getByText('This note is archived. It won’t come up for revision until it’s restored.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Archive note' })).toBeNull();
  await press('Restore note');

  expect(screen.getByText('Restored to Cell Biology.')).toBeVisible();
  expect(screen.queryByText(/^This note is archived/)).toBeNull();
  expect(screen.getByRole('button', { name: 'Archive note' })).toBeVisible();
  expect(getDocument(db, user.id, 'n-mito')).toMatchObject({ isArchived: false, title: 'Mitochondria' });
});

test('restoring from the bottom of the note’s screen says there where it went, and that its deck is still archived', async () => {
  deck('d-old', 'Old deck', { isArchived: true });
  note('n-old', 'Volcanoes', { topicId: 'd-old' });
  archived('n-old', 1);
  await renderRouter('./src/app', { initialUrl: '/note/n-old' });
  await editorPage();

  await press('Restore note');

  const actions = screen.getByRole('button', { name: 'Delete note…' }).parent!;
  expect(within(actions).getByRole('alert')).toHaveTextContent(
    'Restored to Old deck. It won’t come up for revision until Old deck is restored.',
  );
});

test('the warning about an archived deck in the list goes once the deck is restored', async () => {
  deck('d-old', 'Old deck', { isArchived: true });
  note('n-old', 'Volcanoes', { topicId: 'd-old' });
  archived('n-old', 1);
  await openArchived();
  await press('Restore Volcanoes');
  expect(screen.getByRole('alert')).toHaveTextContent(/won’t come up/);

  await press('Options for Old deck');
  await press('Unarchive deck');

  expect(screen.getByRole('alert')).toHaveTextContent('Volcanoes restored to Old deck.');
});

test('the warning on a note’s own screen goes once its deck is restored', async () => {
  deck('d-old', 'Old deck', { isArchived: true });
  note('n-old', 'Volcanoes', { topicId: 'd-old' });
  archived('n-old', 1);
  await renderRouter('./src/app', { initialUrl: '/note/n-old' });
  await editorPage();
  await press('Restore note');
  expect(screen.getByRole('alert')).toHaveTextContent(/won’t come up/);

  // As a sync that brings the deck back from another device.
  await act(async () => {
    updateDocument(db, user.id, 'd-old', { isArchived: false });
    contentChanged();
  });

  expect(screen.getByRole('alert')).toHaveTextContent('Restored to Old deck.');
});

test('a restore is confirmed where the note was, so it shows however far down the list', async () => {
  for (const [at, title] of ['First', 'Second', 'Third'].entries()) {
    note(`n-${at}`, title);
    archived(`n-${at}`, at);
  }
  await openArchived();

  await press('Restore Second');

  const lines = within(list()).getAllByText(/^(First|Second.*|Third)$/).map((line) => line.props.children);
  expect(lines).toEqual(['First', 'Second restored to Ungrouped.', 'Third']);
});

test('with no decks archived, Archived still lists the notes, and says what shows there once it is empty', async () => {
  note('n-loose', 'Opportunity cost');
  archived('n-loose', 1);
  await openArchived();
  expect(rows()).toHaveLength(1);
  expect(screen.queryByText('Decks and notes you archive will show here.')).toBeNull();

  await press('Restore Opportunity cost');

  expect(screen.getByText('Decks and notes you archive will show here.')).toBeVisible();
});

test('a note restored offline is restored on the server once back online', async () => {
  note('n-mito', 'Mitochondria');
  archived('n-mito', 1);
  await openArchived();
  await waitFor(() => expect(server.get('n-mito')).toMatchObject({ isArchived: true }));
  await act(async () => setOffline(true));

  await press('Restore Mitochondria');
  expect(getDocument(db, user.id, 'n-mito')?.isArchived).toBe(false);
  expect(server.get('n-mito')).toMatchObject({ isArchived: true });

  await act(async () => setOffline(false));
  await waitFor(() => expect(server.get('n-mito')).toMatchObject({ isArchived: false }));
});
