import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';

import { allNotes, createDocument } from './storage/content';
import { openAppDatabase, type Database } from './storage/database';
import { content } from './storage/schema';
import { editorPage, typeInEditor } from './test/editorPage';
import { acceptIdToken, network, setOffline, user } from './test/fakes';
import { signedIn } from './test/signedIn';

const { openPages }: typeof import('../__mocks__/react-native-webview') = require('react-native-webview');

const other = 'uid-2';

const DRAFTED = 'Drafted from your note. Edit anything, then add it.';
const KEPT = 'Kept your edits. Tap Redraft for a new draft.';
const FAILED = 'Couldn’t draft this card. Write it yourself, or tap Redraft.';
const SUGGESTED = 'Suggested · tap to change';

let db: Database;

beforeEach(async () => {
  await signedIn();
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.delete(content).run();
});

afterEach(() => {
  jest.useRealTimers();
});

function seedDeck(userId: string, id: string, title: string) {
  createDocument(db, { id, userId, contentType: 'deck', title });
}

function seedTags(userId: string, id: string, tags: string[]) {
  createDocument(db, { id, userId, contentType: 'note', title: id, content: '', tags });
}

const flashcard = { front: 'Why is the inner membrane folded into cristae?', back: 'To increase its surface area.', hint: 'Think of ATP synthase.' };
const cloze = { title: 'Cristae', text: 'The inner membrane folds into {{cristae}}.', answers: ['cristae'] };

// Replies as the API does once it has filtered the model's reply to the kind asked for.
function replying(fields: { deckId?: string | null; tags?: string[] } = {}) {
  network.suggest = (capture) => ({
    flashcard: capture.kind === 'flashcard' ? flashcard : null,
    cloze: capture.kind === 'cloze' ? cloze : null,
    deckId: fields.deckId ?? null,
    tags: fields.tags ?? [],
  });
}

const suggestCalls = (kind?: 'flashcard' | 'cloze' | null) =>
  network.requests.filter(
    (r) =>
      r.url.pathname.endsWith('/ai/completion') &&
      r.body?.preset === 'capture-suggest' &&
      (kind === undefined || r.body.capture.kind === kind),
  );

const linkCalls = () => network.requests.filter((r) => r.url.pathname.endsWith('/ai/completion') && r.body?.preset === 'relate-recall');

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

async function writeNote(title = 'Mitochondria', body = 'Mitochondria have two membranes.') {
  await fireEvent.changeText(screen.getByLabelText('Title'), title);
  await type(body);
}

async function save() {
  jest.useRealTimers();
  const button = screen.getByRole('button', { name: 'Save' });
  await waitFor(() => expect(button).toBeEnabled());
  await fireEvent.press(button);
}

const saved = () => waitFor(() => {
  const note = allNotes(db, user.id).find((doc) => doc.title === 'Mitochondria');
  if (!note) throw new Error('The note has not been saved');
  return note;
});

const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));

test('+ Flashcard drafts the card in one call, sending only the user’s decks and tags, and Redraft asks once more', async () => {
  seedDeck(user.id, 'cells', 'Cell Biology');
  seedDeck(other, 'theirs', 'Their Deck');
  seedTags(user.id, 'mine', ['organelles']);
  seedTags(other, 'their-note', ['secret']);
  let drafts = 0;
  network.suggest = (capture) => {
    drafts += Number(capture.kind === 'flashcard');
    return {
      flashcard: capture.kind === 'flashcard' ? { front: `Front ${drafts}`, back: `Back ${drafts}`, hint: '' } : null,
      cloze: null,
      deckId: null,
      tags: [],
    };
  };
  await openCapture();

  await writeNote();
  await press('Add flashcard');
  await waitFor(() => expect(screen.getByLabelText('Front')).toHaveDisplayValue('Front 1'));
  expect(screen.getByLabelText('Back')).toHaveDisplayValue('Back 1');
  expect(screen.getByText(DRAFTED)).toBeVisible();
  expect(suggestCalls('flashcard')).toHaveLength(1);
  expect(suggestCalls('flashcard')[0].body.capture).toEqual({
    kind: 'flashcard',
    title: 'Mitochondria',
    content: 'Mitochondria have two membranes.',
    decks: [{ id: 'cells', title: 'Cell Biology' }],
    tags: ['organelles'],
  });

  await press('Redraft');
  await waitFor(() => expect(screen.getByLabelText('Front')).toHaveDisplayValue('Front 2'));
  expect(suggestCalls('flashcard')).toHaveLength(2);
  expect(suggestCalls('cloze')).toEqual([]);
});

test('+ Cloze drafts a cloze, which is saved once the user adds it', async () => {
  replying();
  await openCapture();

  await writeNote();
  await press('Add cloze');
  await waitFor(() => expect(screen.getByLabelText('Cloze text')).toHaveDisplayValue(cloze.text));
  expect(screen.getByLabelText('Title (optional)')).toHaveDisplayValue(cloze.title);
  expect(suggestCalls('cloze')).toHaveLength(1);
  await press('Add card');
  await save();

  expect((await saved()).cloze).toEqual(cloze);
  expect(await saved()).not.toHaveProperty('flashcard');
});

test('a draft that arrives after the user started writing the card leaves what they wrote', async () => {
  replying();
  let release!: () => void;
  network.held = new Promise((resolve) => (release = resolve));
  await openCapture();

  await writeNote();
  await press('Add flashcard');
  await waitFor(() => expect(suggestCalls('flashcard')).toHaveLength(1));
  await fireEvent.changeText(screen.getByLabelText('Front'), 'My own question');
  await act(async () => release());
  await pause(1000);

  expect(screen.getByLabelText('Front')).toHaveDisplayValue('My own question');
  expect(screen.getByLabelText('Back')).toHaveDisplayValue('');
  expect(screen.getByText(KEPT)).toBeVisible();
  await fireEvent.changeText(screen.getByLabelText('Back'), 'My own answer');
  await press('Add card');
  await save();

  expect((await saved()).flashcard).toEqual({ front: 'My own question', back: 'My own answer', hint: '' });
});

test('a draft the user discards, before or after it arrives, is not saved', async () => {
  replying();
  await openCapture();

  await writeNote();
  await press('Add flashcard');
  await waitFor(() => expect(screen.getByLabelText('Front')).toHaveDisplayValue(flashcard.front));
  await press('Discard');

  let release!: () => void;
  network.held = new Promise((resolve) => (release = resolve));
  await press('Add cloze');
  await waitFor(() => expect(suggestCalls('cloze')).toHaveLength(1));
  await press('Discard');
  await act(async () => release());
  await pause(1000);

  expect(screen.getByText('Cards · 0')).toBeVisible();
  await save();
  const note = await saved();
  expect(note).not.toHaveProperty('flashcard');
  expect(note).not.toHaveProperty('cloze');
});

test.each([400, 502] as const)('a draft that fails with %i says so on the card, which can still be written by hand', async (status) => {
  network.suggestFails = status;
  await openCapture();

  await writeNote();
  await press('Add flashcard');
  expect(await screen.findByText(FAILED)).toBeVisible();
  await fireEvent.changeText(screen.getByLabelText('Front'), 'Why folds?');
  await fireEvent.changeText(screen.getByLabelText('Back'), 'Surface area');
  await press('Add card');
  await save();

  expect((await saved()).flashcard).toEqual({ front: 'Why folds?', back: 'Surface area', hint: '' });
});

test('offline, no draft, deck or tags are asked for, and none for that note once back online', async () => {
  seedDeck(user.id, 'cells', 'Cell Biology');
  replying({ deckId: 'cells' });
  setOffline(true);
  await openCapture();

  await writeNote();
  await pause(5000);
  await press('Add flashcard');
  expect(screen.queryByText(DRAFTED)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Redraft' })).toBeNull();
  await press('Discard');

  await act(async () => setOffline(false));
  await waitFor(() => expect(screen.queryByText(/^Offline\./)).toBeNull());
  await type('Mitochondria have two membranes, and the inner one folds into cristae for ATP synthase.');
  await pause(5000);
  await press('Add cloze');
  await pause(1000);

  expect(suggestCalls()).toEqual([]);
  expect(screen.queryByText(SUGGESTED)).toBeNull();
});

test('a draft on its way when the phone drops offline fills nothing, even once it reconnects', async () => {
  replying();
  let release!: () => void;
  network.held = new Promise((resolve) => (release = resolve));
  await openCapture();

  await writeNote();
  await press('Add flashcard');
  await waitFor(() => expect(suggestCalls('flashcard')).toHaveLength(1));
  await act(async () => setOffline(true));
  await act(async () => setOffline(false));
  await act(async () => release());
  await pause(1000);

  expect(screen.getByLabelText('Front')).toHaveDisplayValue('');
  expect(screen.queryByText(DRAFTED)).toBeNull();
  expect(suggestCalls('flashcard')).toHaveLength(1);
});

test('a pause suggests a deck and tags, which are not saved unless tapped', async () => {
  seedDeck(user.id, 'cells', 'Cell Biology');
  seedDeck(user.id, 'genetics', 'Genetics');
  seedDeck(other, 'theirs', 'Their Deck');
  seedTags(user.id, 'mine', ['organelles', 'membranes', 'energy']);
  seedTags(other, 'their-note', ['secret']);
  replying({ deckId: 'cells', tags: ['membranes', 'energy'] });
  await openCapture();

  await writeNote();
  await pause(1900);
  expect(suggestCalls()).toEqual([]);
  await pause(100);

  await waitFor(() => expect(screen.getByText(SUGGESTED)).toBeVisible());
  expect(screen.getByRole('button', { name: 'Deck: Cell Biology, suggested' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Suggested tag membranes' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Suggested tag energy' })).toBeVisible();
  expect(suggestCalls(null)).toHaveLength(1);
  expect(suggestCalls(null)[0].body.capture).toEqual({
    kind: null,
    title: 'Mitochondria',
    content: 'Mitochondria have two membranes.',
    decks: [
      { id: 'cells', title: 'Cell Biology' },
      { id: 'genetics', title: 'Genetics' },
    ],
    tags: ['energy', 'membranes', 'organelles'],
  });
  await save();

  const note = await saved();
  expect(note.topicId).toBeNull();
  expect(note.tags).toEqual([]);
});

test('a tapped suggested deck and tag are saved, and the tags left untapped are not', async () => {
  seedDeck(user.id, 'cells', 'Cell Biology');
  seedTags(user.id, 'mine', ['membranes', 'energy']);
  replying({ deckId: 'cells', tags: ['membranes', 'energy'] });
  await openCapture();

  await writeNote();
  await pause(2000);
  await waitFor(() => expect(screen.getByText(SUGGESTED)).toBeVisible());
  await press('Deck: Cell Biology, suggested');
  expect(screen.queryByText(SUGGESTED)).toBeNull();
  expect(screen.getByRole('button', { name: 'Deck: Cell Biology' })).toBeVisible();
  await press('Suggested tag energy');
  expect(screen.getByRole('button', { name: 'Remove tag energy' })).toBeVisible();
  await save();

  const note = await saved();
  expect(note.topicId).toBe('cells');
  expect(note.tags).toEqual(['energy']);
});

test('typing asks for a deck and tags as often as for links: once, and again only when the note changes substantially', async () => {
  seedDeck(user.id, 'cells', 'Cell Biology');
  seedTags(user.id, 'mine', ['membranes']);
  replying({ deckId: 'cells' });
  network.model = (preset) => (preset === 'relate-recall' ? JSON.stringify({ indices: [] }) : '');
  await openCapture();

  const sentence = 'The inner membrane folds into cristae to hold more ATP synthase';
  const words = sentence.split(' ');
  for (let i = 1; i <= words.length; i++) {
    await type(words.slice(0, i).join(' '));
    await pause(400);
  }
  await pause(2000);
  await waitFor(() => expect(screen.getByText(SUGGESTED)).toBeVisible());
  expect(suggestCalls(null)).toHaveLength(1);
  expect(linkCalls()).toHaveLength(1);

  await type(`${sentence} too.`);
  await pause(5000);
  await press('Add flashcard');
  await waitFor(() => expect(screen.getByText(DRAFTED)).toBeVisible());
  await press('Add card');
  expect(suggestCalls(null)).toHaveLength(1);
  expect(suggestCalls('flashcard')).toHaveLength(1);
  expect(linkCalls()).toHaveLength(1);

  await type('Photosynthesis turns light, water and carbon dioxide into sugar in the chloroplast');
  await pause(2000);
  await waitFor(() => expect(suggestCalls(null)).toHaveLength(2));
  expect(linkCalls()).toHaveLength(2);
  expect(suggestCalls('flashcard')).toHaveLength(1);
});

test('a deck or tag the user chose before the reply arrives is kept', async () => {
  seedDeck(user.id, 'cells', 'Cell Biology');
  seedDeck(user.id, 'genetics', 'Genetics');
  seedTags(user.id, 'mine', ['organelles', 'energy']);
  replying({ deckId: 'cells', tags: ['organelles', 'energy'] });
  let release!: () => void;
  network.held = new Promise((resolve) => (release = resolve));
  await openCapture();

  await writeNote();
  await pause(2000);
  await waitFor(() => expect(suggestCalls(null)).toHaveLength(1));
  await press('Deck: Ungrouped');
  await press('Genetics');
  await press('Add tag');
  await press('Add tag organelles');
  await act(async () => release());
  await pause(1000);

  expect(screen.getByRole('button', { name: 'Deck: Genetics' })).toBeVisible();
  expect(screen.queryByText(SUGGESTED)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Suggested tag organelles' })).toBeNull();
  await save();

  const note = await saved();
  expect(note.topicId).toBe('genetics');
  expect(note.tags).toEqual(['organelles']);
});

test('a suggested deck or tag the user does not have is not shown', async () => {
  seedDeck(user.id, 'cells', 'Cell Biology');
  seedDeck(other, 'theirs', 'Their Deck');
  seedTags(user.id, 'mine', ['organelles']);
  seedTags(other, 'their-note', ['secret']);
  replying({ deckId: 'theirs', tags: ['secret', 'organelles'] });
  await openCapture();

  await writeNote();
  await pause(2000);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Suggested tag organelles' })).toBeVisible());

  expect(screen.queryByText(SUGGESTED)).toBeNull();
  expect(screen.getByRole('button', { name: 'Deck: Ungrouped' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Suggested tag secret' })).toBeNull();
});

test('a failed deck-and-tags call leaves capture working by hand', async () => {
  seedDeck(user.id, 'cells', 'Cell Biology');
  network.suggestFails = 502;
  await openCapture();

  await writeNote();
  await pause(2000);
  await waitFor(() => expect(suggestCalls(null)).toHaveLength(1));
  await press('Deck: Ungrouped');
  await press('Cell Biology');
  await save();

  expect((await saved()).topicId).toBe('cells');
  expect(screen).toHavePathname('/');
});

test('replies that arrive after the user left capture are dropped', async () => {
  replying();
  let release!: () => void;
  network.held = new Promise((resolve) => (release = resolve));
  const errors = jest.spyOn(console, 'error');
  await openCapture();

  await writeNote();
  await pause(2000);
  await waitFor(() => expect(suggestCalls(null)).toHaveLength(1));
  await press('Add flashcard');
  await waitFor(() => expect(suggestCalls('flashcard')).toHaveLength(1));
  await press('Discard');
  await press('Close');
  await press('Discard');
  await waitFor(() => expect(openPages.size).toBe(0));
  await act(async () => release());
  await pause(2000);

  expect(screen).toHavePathname('/');
  expect(errors).not.toHaveBeenCalled();
  errors.mockRestore();
});

test('editing a saved note asks the AI for nothing', async () => {
  seedDeck(user.id, 'cells', 'Cell Biology');
  createDocument(db, { id: 'n-mito', userId: user.id, contentType: 'note', title: 'Mitochondria', content: 'Two membranes.', tags: [] });
  replying({ deckId: 'cells' });
  await renderRouter('./src/app', { initialUrl: '/note/n-mito' });
  await editorPage();
  fakePauses();

  await type('Mitochondria have two membranes, and the inner one folds into cristae.');
  await pause(5000);
  await press('Add flashcard');
  await pause(1000);

  expect(suggestCalls()).toEqual([]);
  expect(screen.queryByText(SUGGESTED)).toBeNull();
});
