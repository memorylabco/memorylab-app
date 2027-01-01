import { act, fireEvent, renderRouter, screen, waitFor, within } from './test/router';

import type { ConnectionFields } from '@memorylab/core';
import { createDocument, deleteDocument, documentsToPush, noteConnections, saveConnection, type Database } from '@memorylab/storage';
import { content, syncCheckpoints } from '@memorylab/storage/schema';
import { openAppDatabase } from './storage/appDatabase';
import { contentChanged } from './storage/useContent';
import { editorPage } from './test/editorPage';
import { acceptIdToken, contentServer, network, setOffline, user, type ContentServer } from './test/fakes';
import { openReport, reportDialog, sendReport } from './test/report';
import { signedIn } from './test/signedIn';

let db: Database;

beforeEach(async () => {
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.delete(content).run();
  db.delete(syncCheckpoints).run();
  await signedIn();
});

function seedNote(id: string, title: string, fields: Record<string, unknown> = {}) {
  createDocument(db, { id, userId: user.id, contentType: 'note', title, content: '', tags: [], ...fields });
}

const connect = (fields: ConnectionFields) => saveConnection(db, user.id, fields);

const ai = {
  madeBy: 'ai',
  model: 'gpt-5-mini',
  confidence: 0.93,
  state: 'applied',
} as const;

function seedLibrary() {
  seedNote('spaced', 'Spaced repetition');
  seedNote('curve', 'The forgetting curve');
  seedNote('leitner', 'Leitner boxes');
  seedNote('recall', 'Active recall');
  connect({
    ...ai,
    fromNoteId: 'curve',
    toNoteId: 'spaced',
    relation: 'causes',
    reason: 'Spaced repetition was devised to flatten the forgetting curve.',
  });
  connect({ ...ai, fromNoteId: 'leitner', toNoteId: 'spaced', relation: 'exampleOf', reason: 'Boxes set when each card comes back.' });
}

async function openNote(id: string) {
  await renderRouter('./src/app', { initialUrl: `/note/${id}` });
  await editorPage();
}

const connectionsList = () => screen.getByLabelText('Connections');
// Each link is named by its note's title first, and the rest of what it shows after.
const listed = () =>
  within(connectionsList())
    .queryAllByRole('link')
    .map((link) => link.props.accessibilityLabel.split('. ')[0]);
const linkTo = (title: string) => within(connectionsList()).getByRole('link', { name: new RegExp(`^${title}\\. `) });

async function openPicker() {
  await fireEvent.press(screen.getByRole('button', { name: 'Connect a note' }));
  return screen.findByLabelText('Search your notes');
}

const relatedSearches = () => network.requests.filter((r) => r.url.pathname.endsWith('/notes/related'));

test('a note’s connections are listed by the note at the other end, each saying how the two relate and why', async () => {
  seedLibrary();

  await openNote('spaced');

  expect(listed()).toEqual(['Leitner boxes', 'The forgetting curve']);
  const curve = linkTo('The forgetting curve');
  expect(within(curve).getByText('The forgetting curve causes Spaced repetition')).toBeVisible();
  expect(within(curve).getByText('Spaced repetition was devised to flatten the forgetting curve.')).toBeVisible();
  const leitner = linkTo('Leitner boxes');
  expect(within(leitner).getByText('Leitner boxes is an example of Spaced repetition')).toBeVisible();
});

test('a screen reader reads each connection as it shows: the note, how the two relate, why, and who connected them', async () => {
  seedLibrary();
  connect({ fromNoteId: 'spaced', toNoteId: 'recall' });

  await openNote('spaced');

  expect(linkTo('The forgetting curve').props.accessibilityLabel).toBe(
    'The forgetting curve. The forgetting curve causes Spaced repetition. Spaced repetition was devised to flatten the forgetting curve. Connected by AI.',
  );
  expect(linkTo('Active recall').props.accessibilityLabel).toBe(
    'Active recall. Spaced repetition is connected to Active recall. Connected by you.',
  );
});

test('a connection a person made that the AI hasn’t described yet is listed with no type or reason', async () => {
  seedNote('spaced', 'Spaced repetition');
  seedNote('recall', 'Active recall');
  connect({ fromNoteId: 'spaced', toNoteId: 'recall' });

  await openNote('spaced');

  const recall = linkTo('Active recall');
  expect(within(recall).getByText('Spaced repetition is connected to Active recall')).toBeVisible();
  expect(within(recall).getByText('Connected by you')).toBeVisible();
});

test('removed, outdated and unchecked connections, and those to an archived or deleted note, are not listed', async () => {
  seedLibrary();
  seedNote('archived', 'Archived note', { isArchived: true });
  seedNote('deleted', 'Deleted note');
  deleteDocument(db, user.id, 'deleted');
  connect({ ...ai, fromNoteId: 'spaced', toNoteId: 'archived' });
  connect({ ...ai, fromNoteId: 'spaced', toNoteId: 'deleted' });
  connect({ ...ai, fromNoteId: 'spaced', toNoteId: 'recall', state: 'removed' });
  seedNote('interleaving', 'Interleaving');
  connect({ ...ai, fromNoteId: 'interleaving', toNoteId: 'spaced', state: 'outdated' });
  seedNote('ebbinghaus', 'Ebbinghaus');
  connect({ ...ai, fromNoteId: 'ebbinghaus', toNoteId: 'spaced', state: 'toCheck' });

  await openNote('spaced');

  expect(listed()).toEqual(['Leitner boxes', 'The forgetting curve']);
});

test('a note with no connections says so', async () => {
  seedNote('spaced', 'Spaced repetition');

  await openNote('spaced');

  expect(within(connectionsList()).getByText('No connections yet.')).toBeVisible();
});

test('tapping a connection opens the note at the other end, which lists the connection back', async () => {
  seedLibrary();
  await openNote('spaced');

  await fireEvent.press(linkTo('The forgetting curve'));

  await waitFor(() => expect(screen).toHavePathname('/note/curve'));
  await waitFor(() => expect(screen.getByLabelText('Title')).toHaveDisplayValue('The forgetting curve'));
  expect(listed()).toEqual(['Spaced repetition']);
});

test('going round a cycle of connections comes back to the note already open, with what was typed in it', async () => {
  seedLibrary();
  await openNote('spaced');
  await fireEvent.changeText(screen.getByLabelText('Title'), 'Spaced repetition, unsaved');

  await fireEvent.press(linkTo('Leitner boxes'));
  await waitFor(() => expect(screen).toHavePathname('/note/leitner'));
  await waitFor(() => expect(listed()).toEqual(['Spaced repetition']));
  await fireEvent.press(linkTo('Spaced repetition'));

  await waitFor(() => expect(screen).toHavePathname('/note/spaced'));
  await waitFor(() => expect(screen.getByLabelText('Title')).toHaveDisplayValue('Spaced repetition, unsaved'));
  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Discard' }));
  await waitFor(() => expect(screen).toHavePathname('/note/leitner'));
  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(screen).not.toHavePathname('/note/leitner'));
  expect(screen).not.toHavePathname('/note/spaced');
});

test('a removed connection leaves the list, is kept as removed and waits to be pushed', async () => {
  seedLibrary();
  await openNote('spaced');

  await fireEvent.press(screen.getByRole('button', { name: 'Remove connection to The forgetting curve' }));
  expect(screen.getByText('Remove the connection to “The forgetting curve”?')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Remove' }));

  await waitFor(() => expect(listed()).toEqual(['Leitner boxes']));
  const removed = noteConnections(db, user.id, 'curve');
  expect(removed).toEqual([expect.objectContaining({ fromNoteId: 'curve', toNoteId: 'spaced', state: 'removed', madeBy: 'ai' })]);
  expect(documentsToPush(db, user.id).map((doc) => doc.id)).toContain(removed[0]!.id);
});

test('keeping a connection when asked to remove it leaves it listed and applied', async () => {
  seedLibrary();
  await openNote('spaced');

  await fireEvent.press(screen.getByRole('button', { name: 'Remove connection to Leitner boxes' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Keep' }));

  expect(listed()).toEqual(['Leitner boxes', 'The forgetting curve']);
  expect(noteConnections(db, user.id, 'leitner')).toEqual([expect.objectContaining({ state: 'applied' })]);
});

test('the picker offers the notes related by meaning that aren’t connected yet, and one picked is connected by the person', async () => {
  seedLibrary();
  seedNote('ebbinghaus', 'Ebbinghaus');
  seedNote('archived', 'Archived note', { isArchived: true });
  network.nearest = () => ['curve', 'archived', 'unsynced', 'recall', 'ebbinghaus'];
  await openNote('spaced');

  await openPicker();

  const related = await screen.findByLabelText('Related by meaning');
  await waitFor(() =>
    expect(within(related).getAllByRole('button').map((b) => b.props.accessibilityLabel)).toEqual([
      'Connect Active recall',
      'Connect Ebbinghaus',
    ]),
  );
  expect(relatedSearches()).toHaveLength(1);
  expect(relatedSearches()[0]!.body).toMatchObject({ noteId: 'spaced' });
  expect(relatedSearches()[0]!.body.title).toBeUndefined();

  await fireEvent.press(within(related).getByRole('button', { name: 'Connect Active recall' }));

  await waitFor(() => expect(screen).toHavePathname('/note/spaced'));
  expect(listed()).toEqual(['Active recall', 'Leitner boxes', 'The forgetting curve']);
  const made = noteConnections(db, user.id, 'recall');
  expect(made).toEqual([
    expect.objectContaining({ fromNoteId: 'spaced', toNoteId: 'recall', madeBy: 'person', state: 'applied', relation: null, reason: null }),
  ]);
  expect(documentsToPush(db, user.id).map((doc) => doc.id)).toContain(made[0]!.id);
});

test('a pair whose connection was removed is offered again, and picking it connects it as the person’s', async () => {
  seedLibrary();
  connect({ ...ai, fromNoteId: 'recall', toNoteId: 'spaced', relation: 'sameIdea', reason: 'Old reason.', state: 'removed' });
  network.nearest = () => ['recall'];
  await openNote('spaced');
  await openPicker();

  await fireEvent.press(await screen.findByRole('button', { name: 'Connect Active recall' }));

  await waitFor(() => expect(listed()).toEqual(['Active recall', 'Leitner boxes', 'The forgetting curve']));
  expect(noteConnections(db, user.id, 'recall')).toEqual([
    expect.objectContaining({ madeBy: 'person', state: 'applied', relation: null, reason: null, model: null }),
  ]);
});

test('the picker finds the notes matching what is typed, offline too, leaving out those already connected', async () => {
  seedLibrary();
  seedNote('ebbinghaus', 'Ebbinghaus and the curve');
  setOffline(true);
  await openNote('spaced');
  const search = await openPicker();

  expect(screen.getByText('Related by meaning shows when you’re online.')).toBeVisible();
  await fireEvent.changeText(search, 'curve');

  const matches = await screen.findByLabelText('Notes matching “curve”');
  expect(within(matches).getAllByRole('button').map((b) => b.props.accessibilityLabel)).toEqual(['Connect Ebbinghaus and the curve']);
  expect(relatedSearches()).toEqual([]);

  await fireEvent.press(within(matches).getByRole('button', { name: 'Connect Ebbinghaus and the curve' }));

  await waitFor(() => expect(listed()).toEqual(['Ebbinghaus and the curve', 'Leitner boxes', 'The forgetting curve']));
});

test('typing in the picker shows the notes matching it in place of those related by meaning, which come back once it is cleared', async () => {
  seedLibrary();
  network.nearest = () => ['recall'];
  await openNote('spaced');
  const search = await openPicker();
  await screen.findByLabelText('Related by meaning');

  await fireEvent.changeText(search, 'recall');

  expect(await screen.findByLabelText('Notes matching “recall”')).toBeVisible();
  expect(screen.queryByLabelText('Related by meaning')).toBeNull();

  await fireEvent.changeText(search, '');

  expect(await screen.findByLabelText('Related by meaning')).toBeVisible();
  expect(relatedSearches()).toHaveLength(1);
});

test.each([
  ['has related notes off', () => (network.nearest = undefined)],
  [
    'fails to find them',
    () => {
      network.nearest = () => ['recall'];
      network.relatedFails = true;
    },
  ],
])('the picker asks for a search when the server %s', async (_, server) => {
  seedLibrary();
  server();
  await openNote('spaced');
  const search = await openPicker();

  await waitFor(() => expect(relatedSearches()).toHaveLength(1));
  expect(screen.queryByLabelText('Related by meaning')).toBeNull();
  expect(screen.getByText('Search for a note to connect.')).toBeVisible();
  await fireEvent.changeText(search, 'recall');
  expect(await screen.findByRole('button', { name: 'Connect Active recall' })).toBeVisible();
});

test('related notes found before the phone went offline are not shown again when a later search for them fails', async () => {
  seedLibrary();
  network.nearest = () => ['recall'];
  await openNote('spaced');
  await openPicker();
  await screen.findByLabelText('Related by meaning');

  await act(async () => setOffline(true));
  network.relatedFails = true;
  await act(async () => setOffline(false));

  await waitFor(() => expect(relatedSearches()).toHaveLength(2));
  await waitFor(() => expect(screen.getByText('Search for a note to connect.')).toBeVisible());
  expect(screen.queryByLabelText('Related by meaning')).toBeNull();
});

test('a picker opened for a note not on the phone offers nothing to connect it to', async () => {
  seedLibrary();
  network.nearest = () => ['recall'];

  await renderRouter('./src/app', { initialUrl: '/connect/missing' });

  expect(await screen.findByText('This note isn’t on this phone.')).toBeVisible();
  expect(screen.queryByLabelText('Search your notes')).toBeNull();
  expect(relatedSearches()).toEqual([]);
});

test('a note deleted while its picker is open can no longer be connected', async () => {
  seedLibrary();
  network.nearest = () => ['recall'];
  await openNote('spaced');
  await openPicker();
  await screen.findByRole('button', { name: 'Connect Active recall' });

  await act(async () => {
    deleteDocument(db, user.id, 'spaced');
    contentChanged();
  });

  expect(await screen.findByText('This note isn’t on this phone.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Connect Active recall' })).toBeNull();
});

test('the note being connected, deleted just before a pick, is not connected', async () => {
  seedLibrary();
  network.nearest = () => ['recall'];
  await openNote('spaced');
  await openPicker();
  const pick = await screen.findByRole('button', { name: 'Connect Active recall' });

  deleteDocument(db, user.id, 'spaced');
  await fireEvent.press(pick);

  expect(noteConnections(db, user.id, 'recall')).toEqual([]);
});

test('a note deleted just before it is picked is not connected to', async () => {
  seedLibrary();
  network.nearest = () => ['recall'];
  await openNote('spaced');
  await openPicker();
  const pick = await screen.findByRole('button', { name: 'Connect Active recall' });

  deleteDocument(db, user.id, 'recall');
  await fireEvent.press(pick);

  expect(noteConnections(db, user.id, 'recall')).toEqual([]);
});

test('a connection the AI made just before its note is picked is kept as the AI made it', async () => {
  seedLibrary();
  network.nearest = () => ['recall'];
  await openNote('spaced');
  await openPicker();
  const pick = await screen.findByRole('button', { name: 'Connect Active recall' });

  connect({ ...ai, fromNoteId: 'recall', toNoteId: 'spaced', relation: 'partOf', reason: 'Each review is a recall.' });
  await fireEvent.press(pick);

  expect(noteConnections(db, user.id, 'recall')).toEqual([
    expect.objectContaining({ madeBy: 'ai', relation: 'partOf', reason: 'Each review is a recall.', state: 'applied' }),
  ]);
});

test('a connection made on the phone reaches the server, and one removed reaches it removed', async () => {
  const server: ContentServer = (network.server = contentServer());
  seedLibrary();
  network.nearest = () => ['recall'];
  await openNote('spaced');
  await openPicker();
  await fireEvent.press(await screen.findByRole('button', { name: 'Connect Active recall' }));
  const [made] = noteConnections(db, user.id, 'recall');

  await waitFor(() => expect(server.get(made!.id)).toMatchObject({ madeBy: 'person', state: 'applied', fromNoteId: 'spaced' }));

  await waitFor(() => expect(screen).toHavePathname('/note/spaced'));
  await fireEvent.press(screen.getByRole('button', { name: 'Remove connection to Active recall' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Remove' }));

  await waitFor(() => expect(server.get(made!.id)).toMatchObject({ state: 'removed' }));
});

test('a connection synced from another device shows on the open note', async () => {
  const server: ContentServer = (network.server = contentServer());
  seedLibrary();
  await openNote('spaced');
  await waitFor(() => expect(server.get('spaced')).toBeDefined());

  server.save({
    id: 'connection-6-recall-spaced',
    contentType: 'connection',
    fromNoteId: 'recall',
    toNoteId: 'spaced',
    relation: 'partOf',
    reason: 'Recall is what each spaced review asks for.',
    fromQuestion: null,
    toQuestion: null,
    madeBy: 'ai',
    model: 'gpt-5-mini',
    confidence: 0.95,
    state: 'applied',
    updatedAt: Date.now(),
  });
  await act(() => jest.advanceTimersByTimeAsync(60_000));

  await waitFor(() => expect(listed()).toEqual(['Active recall', 'Leitner boxes', 'The forgetting curve']));
});

test('a reason the AI wrote for a connection can be reported, even for one the person made, and no other can', async () => {
  seedLibrary();
  seedNote('interleaving', 'Interleaving');
  connect({ fromNoteId: 'spaced', toNoteId: 'recall', relation: 'causes', reason: 'Spacing forces recall.' });
  connect({ fromNoteId: 'spaced', toNoteId: 'interleaving' });
  await openNote('spaced');
  const reports = within(connectionsList())
    .getAllByRole('button', { name: /^Report/ })
    .map((button) => button.props.accessibilityLabel);
  expect(reports).toEqual(['Active recall', 'Leitner boxes', 'The forgetting curve'].map((title) => `Report reason for ${title}`));

  await openReport('Report reason for Active recall');
  expect(reportDialog().getByText(/The report holds this reason and anything you write here/)).toBeVisible();
  expect(reportDialog().getByText(/can repeat some of your notes\. No other part of them is sent/)).toBeVisible();
  expect(reportDialog().getByText('Spacing forces recall.')).toBeVisible();
  await sendReport();

  expect(network.reports).toEqual([{ kind: 'connectionReason', answer: 'Spacing forces recall.' }]);
  expect(screen).toHavePathname('/note/spaced');
});
