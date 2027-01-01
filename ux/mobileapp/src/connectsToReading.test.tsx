import { act, fireEvent, renderRouter, screen, waitFor, within } from './test/router';

import { allNotes, createDocument, deleteDocument, type Database } from '@memorylab/storage';
import { content, syncCheckpoints } from '@memorylab/storage/schema';
import { openAppDatabase } from './storage/appDatabase';
import { contentChanged } from './storage/useContent';
import { acceptIdToken, contentServer, network, setOffline, user, type ContentServer } from './test/fakes';
import { openReport, sendReport, writeInReport } from './test/report';
import { signedIn } from './test/signedIn';

const { openPages }: typeof import('../__mocks__/react-native-webview') = require('react-native-webview');

let db: Database;
let server: ContentServer;

beforeEach(async () => {
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.delete(content).run();
  db.delete(syncCheckpoints).run();
  await signedIn();
  server = network.server = contentServer();
});

function seedNote(id: string, title: string, fields: Record<string, unknown> = {}) {
  createDocument(db, { id, userId: user.id, contentType: 'note', title, content: '', tags: [], ...fields });
}

function seedLibrary() {
  seedNote('curve', 'The forgetting curve', { referenceId: 'page-ebbinghaus' });
  seedNote('leitner', 'Leitner boxes', { referenceId: 'page-leitner' });
  seedNote('recall', 'Active recall', { referenceId: 'page-recall' });
  seedNote('interleaving', 'Interleaving');
}

async function typeInEditor(text: string) {
  const [page] = openPages;
  await act(async () => {
    const paragraph = page.document.createElement('p');
    paragraph.append(page.document.createTextNode(text));
    page.document.querySelector('.ProseMirror')!.append(paragraph);
  });
}

/** Makes a note through the capture screen from Home, and returns its id once it has reached the server. */
async function capture(title: string) {
  await fireEvent.press(screen.getByRole('button', { name: 'New note' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Write it myself' }));
  await waitFor(() => expect([...openPages][0]?.document.querySelector('.ProseMirror')).toBeTruthy(), { timeout: 5000 });
  await fireEvent.changeText(screen.getByLabelText('Title'), title);
  await typeInEditor(`${title}, in my own words`);
  const save = screen.getByRole('button', { name: 'Save' });
  await waitFor(() => expect(save).toBeEnabled(), { timeout: 5000 });
  await fireEvent.press(save);
  await waitFor(() => expect(screen).toHavePathname('/'));
  const id = allNotes(db, user.id).find((note) => note.title === title)!.id;
  await waitFor(() => expect(server.get(id)).toBeDefined());
  return id;
}

let confidence = 0.9;

/** Connects the notes on the server as its AI does, after a note syncs. */
function aiConnects(fromNoteId: string, toNoteId: string, reason: string | null, fields: Record<string, unknown> = {}) {
  server.save({
    id: `connection-${fromNoteId}-${toNoteId}`,
    contentType: 'connection',
    fromNoteId,
    toNoteId,
    relation: 'causes',
    reason,
    fromQuestion: null,
    toQuestion: null,
    madeBy: 'ai',
    model: 'gpt-5-mini',
    confidence: (confidence -= 0.01),
    state: 'applied',
    ...fields,
  });
}

/** Syncs again, as the phone does once a minute or on reconnecting. */
async function syncAgain() {
  await act(async () => setOffline(true));
  await act(async () => setOffline(false));
}

const card = () => screen.queryByLabelText('Connects to what you read');
// Each link is named by its note's title first, and its reason after.
const shown = () =>
  within(card()!)
    .queryAllByRole('link')
    .map((link) => link.props.accessibilityLabel.split('. ')[0]);

test('once a new note’s connections sync, Home shows the notes from other sources it connects to, each with its reason', async () => {
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/' });
  const id = await capture('Spaced repetition');
  expect(card()).toBeNull();

  aiConnects(id, 'curve', 'Spaced repetition was devised to flatten the forgetting curve.');
  aiConnects('leitner', id, 'Leitner boxes schedule cards by spaced repetition.');
  await syncAgain();

  await waitFor(() => expect(card()).not.toBeNull());
  expect(within(card()!).getByText('Connects to what you read')).toBeVisible();
  expect(shown()).toEqual(['The forgetting curve', 'Leitner boxes']);
  expect(within(card()!).getByText('Spaced repetition was devised to flatten the forgetting curve.')).toBeVisible();
  expect(within(card()!).getByText('Leitner boxes schedule cards by spaced repetition.')).toBeVisible();
});

test('nothing shows for a new note with no connections, as while the server’s graph is off', async () => {
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/' });
  await capture('Spaced repetition');

  await syncAgain();

  expect(card()).toBeNull();
});

test('nothing shows for connections that aren’t applied, or to archived notes', async () => {
  seedLibrary();
  seedNote('archived', 'Archived note', { referenceId: 'page-archived', isArchived: true });
  await renderRouter('./src/app', { initialUrl: '/' });
  const id = await capture('Spaced repetition');

  aiConnects(id, 'curve', 'Removed by the person.', { state: 'removed' });
  aiConnects(id, 'leitner', 'Outdated.', { state: 'outdated' });
  aiConnects(id, 'archived', 'To an archived note.');
  await syncAgain();

  await waitFor(() => expect(server.pulls.length).toBeGreaterThan(2));
  expect(card()).toBeNull();
});

test('Home shows the three surest of a new note’s connections', async () => {
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/' });
  const id = await capture('Spaced repetition');

  aiConnects(id, 'curve', 'Second surest.', { confidence: 0.8 });
  aiConnects(id, 'interleaving', 'Least sure.', { confidence: 0.5 });
  aiConnects(id, 'leitner', 'Surest.', { confidence: 0.95 });
  aiConnects(id, 'recall', 'Third surest.', { confidence: 0.7 });
  await syncAgain();

  await waitFor(() => expect(card()).not.toBeNull());
  expect(shown()).toEqual(['Leitner boxes', 'The forgetting curve', 'Active recall']);
});

test('a connection with no reason yet says how the two notes relate', async () => {
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/' });
  const id = await capture('Spaced repetition');

  aiConnects('curve', id, null);
  await syncAgain();

  await waitFor(() => expect(card()).not.toBeNull());
  expect(within(card()!).getByText('The forgetting curve causes Spaced repetition')).toBeVisible();
});

test('tapping a connection opens the note it connects to', async () => {
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/' });
  const id = await capture('Spaced repetition');
  aiConnects(id, 'curve', 'Spaced repetition was devised to flatten the forgetting curve.');
  await syncAgain();
  await waitFor(() => expect(card()).not.toBeNull());

  await fireEvent.press(within(card()!).getByRole('link', { name: /^The forgetting curve\. / }));

  expect(screen).toHavePathname('/note/curve');
});

test('the card stays hidden once hidden, and the next new note shows its own connections', async () => {
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/' });
  const first = await capture('Spaced repetition');
  aiConnects(first, 'curve', 'Spaced repetition was devised to flatten the forgetting curve.');
  await syncAgain();
  await waitFor(() => expect(card()).not.toBeNull());

  await fireEvent.press(screen.getByRole('button', { name: 'Hide what your note connects to' }));
  expect(card()).toBeNull();
  await screen.unmount();
  await renderRouter('./src/app', { initialUrl: '/' });
  await waitFor(() => expect(server.pulls.length).toBeGreaterThan(3));
  expect(card()).toBeNull();

  const second = await capture('Retrieval practice');
  aiConnects(second, 'recall', 'Retrieval practice is active recall.');
  await syncAgain();
  await waitFor(() => expect(card()).not.toBeNull());
  expect(shown()).toEqual(['Active recall']);
});

test('the card is still on Home after the app is closed and opened again', async () => {
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/' });
  const id = await capture('Spaced repetition');
  aiConnects(id, 'curve', 'Spaced repetition was devised to flatten the forgetting curve.');
  await syncAgain();
  await waitFor(() => expect(card()).not.toBeNull());

  await screen.unmount();
  await renderRouter('./src/app', { initialUrl: '/' });

  await waitFor(() => expect(card()).not.toBeNull());
  expect(shown()).toEqual(['The forgetting curve']);
});

test('deleting the new note takes its card off Home', async () => {
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/' });
  const id = await capture('Spaced repetition');
  aiConnects(id, 'curve', 'Spaced repetition was devised to flatten the forgetting curve.');
  await syncAgain();
  await waitFor(() => expect(card()).not.toBeNull());

  await act(async () => {
    deleteDocument(db, user.id, id);
    contentChanged();
  });

  expect(card()).toBeNull();
});

const mergeCard = () => screen.queryByLabelText('Merge your new note');

/** Offers on the server, as its AI does, to merge the new note into the older note it repeats. */
function aiOffersMerge(fromNoteId: string, toNoteId: string) {
  aiConnects(fromNoteId, toNoteId, 'Both say reviews flatten the forgetting curve.', {
    relation: 'sameIdea',
    state: 'toMerge',
    confidence: 0.97,
  });
}

test('a new note that repeats an older one asks on Home to merge, in place of what it connects to, and opens the note to decide', async () => {
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/' });
  const id = await capture('Spaced repetition');

  aiConnects(id, 'leitner', 'Leitner boxes schedule cards by spaced repetition.');
  aiOffersMerge(id, 'curve');
  await syncAgain();

  await waitFor(() => expect(mergeCard()).not.toBeNull());
  expect(within(mergeCard()!).getByRole('header', { name: 'Merge with “The forgetting curve”?' })).toBeVisible();
  expect(within(mergeCard()!).getByText('Your note “Spaced repetition” may say the same as one you have.')).toBeVisible();
  expect(card()).toBeNull();

  await fireEvent.press(within(mergeCard()!).getByRole('link', { name: 'Review the merge' }));

  expect(screen).toHavePathname(`/note/${id}`);
  expect(await screen.findByLabelText('Merge offer')).toBeVisible();
});

test('hiding the merge card keeps the offer on the note, and Home shows what the note connects to', async () => {
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/' });
  const id = await capture('Spaced repetition');
  aiConnects(id, 'leitner', 'Leitner boxes schedule cards by spaced repetition.');
  aiOffersMerge(id, 'curve');
  await syncAgain();
  await waitFor(() => expect(mergeCard()).not.toBeNull());

  await fireEvent.press(screen.getByRole('button', { name: 'Hide the merge offer' }));

  expect(mergeCard()).toBeNull();
  await waitFor(() => expect(card()).not.toBeNull());
  expect(shown()).toEqual(['Leitner boxes']);
  await screen.unmount();
  await renderRouter('./src/app', { initialUrl: '/' });
  await waitFor(() => expect(card()).not.toBeNull());
  expect(mergeCard()).toBeNull();
  expect(server.get(`connection-${id}-curve`)).toMatchObject({ state: 'toMerge' });

  await screen.unmount();
  await renderRouter('./src/app', { initialUrl: `/note/${id}` });
  expect(await screen.findByLabelText('Merge offer')).toBeVisible();
});

test('once both notes are kept, Home shows what the new note connects to, the older note included', async () => {
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/' });
  const id = await capture('Spaced repetition');
  aiOffersMerge(id, 'curve');
  await syncAgain();
  await waitFor(() => expect(mergeCard()).not.toBeNull());
  await fireEvent.press(within(mergeCard()!).getByRole('link', { name: 'Review the merge' }));

  await fireEvent.press(await screen.findByRole('button', { name: 'Keep both' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));

  await waitFor(() => expect(screen).toHavePathname('/'));
  await waitFor(() => expect(card()).not.toBeNull());
  expect(mergeCard()).toBeNull();
  expect(shown()).toEqual(['The forgetting curve']);
});

test('a reason on Home can be reported, and a sync that takes the card away meanwhile loses nothing of the report', async () => {
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/' });
  const id = await capture('Spaced repetition');
  aiConnects(id, 'curve', 'It flattens the curve.');
  aiConnects(id, 'leitner', null);
  await syncAgain();
  await waitFor(() => expect(card()).not.toBeNull());
  expect(screen.queryByRole('button', { name: 'Report reason for Leitner boxes' })).toBeNull();

  await openReport('Report reason for The forgetting curve');
  await writeInReport('This is cruel.');
  aiConnects(id, 'curve', 'It flattens the curve.', { state: 'removed' });
  aiConnects(id, 'leitner', null, { state: 'removed' });
  await syncAgain();
  await waitFor(() => expect(card()).toBeNull());
  await sendReport();

  expect(network.reports).toEqual([{ kind: 'connectionReason', answer: 'It flattens the curve.', comment: 'This is cruel.' }]);
});
