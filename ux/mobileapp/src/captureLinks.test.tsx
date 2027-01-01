import { act, fireEvent, renderRouter, screen, waitFor } from './test/router';

import { allNotes, createDocument, deleteDocument, type Database } from '@memorylab/storage';
import { openAppDatabase } from './storage/appDatabase';
import { content } from '@memorylab/storage/schema';
import { editorPage, typeInEditor } from './test/editorPage';
import { acceptIdToken, network, setOffline, user } from './test/fakes';
import { signedIn } from './test/signedIn';
import { saveSession } from './auth/session';

const { openPages }: typeof import('../__mocks__/react-native-webview') = require('react-native-webview');

const other = 'uid-2';

let db: Database;

beforeEach(async () => {
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.delete(content).run();
  await signedIn();
});

afterEach(() => {
  jest.useRealTimers();
});

function seedNote(userId: string, id: string, title: string, text = '', fields: Record<string, unknown> = {}) {
  createDocument(db, { id, userId, contentType: 'note', title, content: text, tags: [], ...fields });
}

// The search finds the notes `ids`, nearest first, for text that mentions `when`, and nothing for any other.
function relating(ids: string[], when = '') {
  network.nearest = (text) => (text.includes(when) ? ids : []);
}

const searches = () => network.requests.filter((r) => r.url.pathname.endsWith('/notes/related'));
const completions = () => network.requests.filter((r) => r.url.pathname.endsWith('/ai/completion'));

// Only the pause timer is faked; the editor's page and its messages keep real time.
function fakePauses() {
  jest.useFakeTimers({
    doNotFake: [
      'Date',
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
    ],
  });
}

async function openCapture() {
  await renderRouter('./src/app', { initialUrl: '/capture' });
  await editorPage();
  fakePauses();
}

async function pause(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

// Types the note's body and waits until the form has it, so a pause starts from the last keystroke.
async function type(text: string) {
  await typeInEditor(text);
  await act(async () => {
    for (let i = 0; i < 50; i++) await new Promise<void>((resolve) => setImmediate(resolve));
  });
}

const suggestion = (title: string) => screen.queryByRole('button', { name: `Link ${title}` });
const suggestions = () =>
  screen.queryAllByRole('button', { name: /^Link (?!a note$)/ }).map((button) => button.props.accessibilityLabel.replace(/^Link /, ''));

test('a two-second pause in typing suggests the user’s notes nearest in meaning, nearest first', async () => {
  seedNote(user.id, 'krebs', 'Krebs cycle', 'The citric acid cycle runs in the matrix.');
  seedNote(user.id, 'golgi', 'Golgi apparatus', 'Packages proteins.');
  relating(['golgi', 'krebs']);
  await openCapture();

  await fireEvent.changeText(screen.getByLabelText('Title'), 'Mitochondria');
  await type('Mitochondria have two membranes and their own DNA.');
  await pause(1900);
  expect(searches()).toEqual([]);

  await pause(100);
  await waitFor(() => expect(suggestion('Krebs cycle')).toBeVisible());
  expect(suggestions()).toEqual(['Golgi apparatus', 'Krebs cycle']);
  expect(screen.getByText('Dashed items are suggestions. Tap to add.')).toBeVisible();
  expect(searches()).toHaveLength(1);
  expect(searches()[0].body).toMatchObject({ title: 'Mitochondria', content: 'Mitochondria have two membranes and their own DNA.' });
  expect(completions().map((r) => r.body.preset)).toEqual(['capture-suggest']);
});

test('a found note that is archived, deleted or not on the phone is not suggested', async () => {
  seedNote(user.id, 'krebs', 'Krebs cycle');
  seedNote(user.id, 'cristae', 'Cristae', '', { isArchived: true });
  seedNote(user.id, 'golgi', 'Golgi apparatus');
  deleteDocument(db, user.id, 'golgi');
  seedNote(user.id, 'mito', 'Mitochondrion');
  seedNote(user.id, 'atp', 'ATP synthase');
  relating(['cristae', 'golgi', 'unsynced', 'krebs', 'mito', 'atp']);
  await openCapture();

  await fireEvent.changeText(screen.getByLabelText('Title'), 'Mitochondria');
  await type('Mitochondria have two membranes.');
  await pause(2000);
  await waitFor(() => expect(suggestion('Krebs cycle')).toBeVisible());
  expect(suggestions()).toEqual(['Krebs cycle', 'Mitochondrion', 'ATP synthase']);
});

test('at most three notes are suggested, nearest first', async () => {
  for (let i = 1; i <= 5; i++) seedNote(user.id, `n${i}`, `Note ${i}`);
  relating(['n4', 'n2', 'n5', 'n1', 'n3']);
  await openCapture();

  await fireEvent.changeText(screen.getByLabelText('Title'), 'Mitochondria');
  await type('Mitochondria have two membranes.');
  await pause(2000);
  await waitFor(() => expect(suggestion('Note 4')).toBeVisible());
  expect(suggestions()).toEqual(['Note 4', 'Note 2', 'Note 5']);
});

test('notes the note already links to are left out of the search, so others take their place', async () => {
  for (let i = 1; i <= 4; i++) seedNote(user.id, `n${i}`, `Note ${i}`);
  relating(['n1', 'n2', 'n3', 'n4']);
  await openCapture();

  await fireEvent.changeText(screen.getByLabelText('Title'), 'Mitochondria');
  await type('Mitochondria have two membranes.');
  await pause(2000);
  await waitFor(() => expect(suggestions()).toEqual(['Note 1', 'Note 2', 'Note 3']));
  await fireEvent.press(suggestion('Note 1')!);
  await waitFor(() => expect(screen.getByLabelText('Linked to Note 1')).toBeVisible());

  await fireEvent.changeText(screen.getByLabelText('Title'), 'Mitochondria, the powerhouse of every living cell');
  await pause(2000);
  await waitFor(() => expect(suggestions()).toEqual(['Note 2', 'Note 3', 'Note 4']));
});

test('typing a sentence asks once, and asks again only when the note changes substantially', async () => {
  seedNote(user.id, 'krebs', 'Krebs cycle');
  relating(['krebs']);
  await openCapture();

  const sentence = 'The inner membrane folds into cristae to hold more ATP synthase';
  const words = sentence.split(' ');
  for (let i = 1; i <= words.length; i++) {
    await type(words.slice(0, i).join(' '));
    await pause(400);
  }
  await pause(2000);
  await waitFor(() => expect(suggestion('Krebs cycle')).toBeVisible());
  expect(searches()).toHaveLength(1);

  await type(`${sentence} too.`);
  await pause(5000);
  expect(searches()).toHaveLength(1);

  await type('Photosynthesis turns light, water and carbon dioxide into sugar in the chloroplast');
  await pause(2000);
  await waitFor(() => expect(searches()).toHaveLength(2));
});

test('a linked note listed under a new note opens, and going back returns to the new note', async () => {
  seedNote(user.id, 'krebs', 'Krebs cycle');
  relating(['krebs']);
  await openCapture();
  await fireEvent.changeText(screen.getByLabelText('Title'), 'Mitochondria');
  await type('Mitochondria have two membranes.');
  await pause(2000);
  await waitFor(() => expect(suggestion('Krebs cycle')).toBeVisible());
  await fireEvent.press(suggestion('Krebs cycle')!);

  await fireEvent.press(await screen.findByRole('link', { name: 'Linked to Krebs cycle' }));

  expect(screen).toHavePathname('/note/krebs');
  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  expect(screen).toHavePathname('/capture');
  expect(screen.getByLabelText('Title')).toHaveDisplayValue('Mitochondria');
  expect(screen.getByRole('link', { name: 'Linked to Krebs cycle' })).toBeVisible();
});

test('a tapped suggestion is saved as the web’s [[noteId|title]] link, which the editor reads back', async () => {
  seedNote(user.id, 'krebs', 'Krebs cycle');
  seedNote(user.id, 'golgi', 'Golgi apparatus');
  relating(['krebs', 'golgi']);
  await openCapture();

  await fireEvent.changeText(screen.getByLabelText('Title'), 'Mitochondria');
  await type('Mitochondria have two membranes.');
  await pause(2000);
  await waitFor(() => expect(suggestion('Krebs cycle')).toBeVisible());
  await fireEvent.press(suggestion('Krebs cycle')!);
  await waitFor(() => expect(screen.getByLabelText('Linked to Krebs cycle')).toBeVisible());
  expect(suggestion('Krebs cycle')).toBeNull();

  jest.useRealTimers();
  const save = screen.getByRole('button', { name: 'Save' });
  await waitFor(() => expect(save).toBeEnabled());
  await fireEvent.press(save);

  const saved = () => allNotes(db, user.id).find((note) => note.title === 'Mitochondria');
  await waitFor(() => expect(saved()).toBeDefined());
  expect(saved()!.content).toBe('Mitochondria have two membranes. [[krebs|Krebs cycle]]');

  await renderRouter('./src/app', { initialUrl: `/note/${saved()!.id}` });
  const page = await editorPage();
  const link = page.document.querySelector('[data-note-id="krebs"]');
  expect(link?.textContent).toBe('Krebs cycle');
});

test('a suggestion left untapped is not saved', async () => {
  seedNote(user.id, 'krebs', 'Krebs cycle');
  relating(['krebs']);
  await openCapture();

  await fireEvent.changeText(screen.getByLabelText('Title'), 'Mitochondria');
  await type('Mitochondria have two membranes.');
  await pause(2000);
  await waitFor(() => expect(suggestion('Krebs cycle')).toBeVisible());

  jest.useRealTimers();
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(allNotes(db, user.id)).toHaveLength(2));
  expect(allNotes(db, user.id).find((note) => note.title === 'Mitochondria')!.content).toBe('Mitochondria have two membranes.');
});

test('offline, capture shows the banner and asks nothing, then nothing for that note once back online', async () => {
  seedNote(user.id, 'krebs', 'Krebs cycle');
  relating(['krebs']);
  setOffline(true);
  await openCapture();

  expect(
    await screen.findByText('Offline. AI suggestions are off. Your note saves on this phone and syncs when you’re back online.'),
  ).toBeVisible();
  await fireEvent.changeText(screen.getByLabelText('Title'), 'Mitochondria');
  await type('Mitochondria have two membranes.');
  await pause(5000);

  await act(async () => setOffline(false));
  await waitFor(() => expect(screen.queryByText(/^Offline\./)).toBeNull());
  await type('Mitochondria have two membranes, and the inner one folds into cristae for ATP synthase.');
  await pause(5000);

  expect(searches()).toEqual([]);
  expect(completions()).toEqual([]);
  expect(suggestion('Krebs cycle')).toBeNull();
});

test('a note typed before the phone drops offline asks nothing once it reconnects', async () => {
  seedNote(user.id, 'krebs', 'Krebs cycle');
  relating(['krebs']);
  await openCapture();

  await type('Mitochondria have two membranes.');
  await pause(1000);
  await act(async () => setOffline(true));
  expect(await screen.findByText(/^Offline\./)).toBeVisible();
  await act(async () => setOffline(false));
  await pause(5000);
  await type('Mitochondria have two membranes, and the inner one folds into cristae for ATP synthase.');
  await pause(5000);

  expect(searches()).toEqual([]);
  expect(completions()).toEqual([]);
});

test('a reply that arrives after the user rewrote the note adds no suggestions for the old text', async () => {
  seedNote(user.id, 'krebs', 'Krebs cycle');
  relating(['krebs'], 'Mitochondria');
  let release!: () => void;
  network.held = new Promise((resolve) => (release = resolve));
  await openCapture();

  await type('Mitochondria have two membranes.');
  await pause(2000);
  await waitFor(() => expect(searches()).toHaveLength(1));
  await type('Photosynthesis turns light, water and carbon dioxide into sugar.');
  await act(async () => release());
  await pause(1000);
  expect(suggestion('Krebs cycle')).toBeNull();

  await pause(1000);
  await waitFor(() => expect(searches()).toHaveLength(2));
  expect(suggestion('Krebs cycle')).toBeNull();
});

test('a reply that arrives after the user left capture is dropped', async () => {
  seedNote(user.id, 'krebs', 'Krebs cycle');
  relating(['krebs']);
  let release!: () => void;
  network.held = new Promise((resolve) => (release = resolve));
  const errors = jest.spyOn(console, 'error');
  await openCapture();

  await type('Mitochondria have two membranes.');
  await pause(2000);
  await waitFor(() => expect(searches()).toHaveLength(1));
  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Discard' }));
  await waitFor(() => expect(openPages.size).toBe(0));
  await act(async () => release());
  await pause(2000);

  expect(screen).toHavePathname('/');
  expect(errors).not.toHaveBeenCalled();
  errors.mockRestore();
});

test('a note is not sent when capture closes while the sign-in is being refreshed', async () => {
  await saveSession({ user, idToken: 'expiring-id-token', refreshToken: network.validRefreshToken, expiresAt: Date.now() + 30_000 });
  seedNote(user.id, 'krebs', 'Krebs cycle');
  relating(['krebs']);
  let release!: () => void;
  network.held = new Promise((resolve) => (release = resolve));
  await openCapture();

  await type('Mitochondria have two membranes.');
  await pause(2000);
  await waitFor(() => expect(network.requests.some((r) => r.url.pathname.endsWith('/authenticate/refresh'))).toBe(true));
  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Discard' }));
  await waitFor(() => expect(openPages.size).toBe(0));
  await act(async () => release());
  await pause(2000);

  expect(searches()).toEqual([]);
  expect(completions()).toEqual([]);
});

test('a suggested note with no title is linked as Untitled note', async () => {
  seedNote(user.id, 'untitled', '', 'The citric acid cycle runs in the matrix.');
  relating(['untitled']);
  await openCapture();

  await fireEvent.changeText(screen.getByLabelText('Title'), 'Mitochondria');
  await type('Mitochondria have two membranes.');
  await pause(2000);
  await waitFor(() => expect(suggestion('Untitled note')).toBeVisible());
  await fireEvent.press(suggestion('Untitled note')!);
  await waitFor(() => expect(screen.getByLabelText('Linked to Untitled note')).toBeVisible());

  jest.useRealTimers();
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(allNotes(db, user.id)).toHaveLength(2));
  expect(allNotes(db, user.id).find((note) => note.title === 'Mitochondria')!.content).toBe(
    'Mitochondria have two membranes. [[untitled|Untitled note]]',
  );
});

test('a failed search leaves capture working by hand', async () => {
  seedNote(user.id, 'krebs', 'Krebs cycle');
  relating(['krebs']);
  network.relatedFails = true;
  await openCapture();

  await fireEvent.changeText(screen.getByLabelText('Title'), 'Mitochondria');
  await type('Mitochondria have two membranes.');
  await pause(2000);
  await waitFor(() => expect(searches()).toHaveLength(1));
  expect(suggestions()).toEqual([]);

  jest.useRealTimers();
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(allNotes(db, user.id)).toHaveLength(2));
  expect(screen).toHavePathname('/');
});

test('while the server’s related notes are off, capture suggests no links and works by hand', async () => {
  seedNote(user.id, 'krebs', 'Krebs cycle');
  const errors = jest.spyOn(console, 'error');
  await openCapture();

  await fireEvent.changeText(screen.getByLabelText('Title'), 'Mitochondria');
  await type('Mitochondria have two membranes.');
  await pause(2000);
  await waitFor(() => expect(searches()).toHaveLength(1));
  expect(suggestions()).toEqual([]);
  expect(screen.queryByText('Dashed items are suggestions. Tap to add.')).toBeNull();

  jest.useRealTimers();
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(allNotes(db, user.id)).toHaveLength(2));
  expect(screen).toHavePathname('/');
  expect(errors).not.toHaveBeenCalled();
  errors.mockRestore();
});
