import { act, fireEvent, renderRouter, screen, waitFor } from './test/router';

import type { AiMode } from '@memorylab/core';
import { allNotes, changeAiMode, createDocument, getDocument, type Database } from '@memorylab/storage';
import { openAppDatabase } from './storage/appDatabase';
import { contentChanged } from './storage/useContent';
import { content } from '@memorylab/storage/schema';
import { editorPage, typeInEditor } from './test/editorPage';
import { acceptIdToken, network, setOffline, user } from './test/fakes';
import { signedIn } from './test/signedIn';

const { openPages }: typeof import('../__mocks__/react-native-webview') = require('react-native-webview');

const other = 'uid-2';

const DRAFTED = 'Drafted from your note. Edit anything, then add it.';
const KEPT = 'Kept your edits. Tap Redraft for a new draft.';
const FAILED = 'Couldn’t draft this card. Write it yourself, or tap Redraft.';
const askDeck = (deck: string) => `Add to ${deck}?`;
const askTag = (tag: string) => `Tag it #${tag}?`;
const ASKED = /^(Add to .*|Tag it #.*)\?$/;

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

const setMode = (mode: AiMode) => changeAiMode(db, user.id, mode);

// As a sync that brings the setting from another device.
const switchMode = (mode: AiMode) =>
  act(async () => {
    setMode(mode);
    contentChanged();
  });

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

const linkCalls = () => network.requests.filter((r) => r.url.pathname.endsWith('/notes/related'));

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
    noteId: expect.any(String),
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
  expect(screen.queryByText(ASKED)).toBeNull();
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

const otherTopic = 'Photosynthesis turns light, water and carbon dioxide into sugar in the chloroplast';

test('under Copilot, a pause asks about the suggested deck and each tag, and saves none unless added', async () => {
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

  await waitFor(() => expect(screen.getByText(askDeck('Cell Biology'))).toBeVisible());
  expect(screen.getByText(askTag('membranes'))).toBeVisible();
  expect(screen.getByText(askTag('energy'))).toBeVisible();
  expect(screen.getByRole('button', { name: 'Deck: Ungrouped' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Remove tag membranes' })).toBeNull();
  expect(suggestCalls(null)).toHaveLength(1);
  expect(suggestCalls(null)[0].body.capture).toEqual({
    noteId: expect.any(String),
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
  expect(note.id).toBe(suggestCalls(null)[0].body.capture.noteId);
  expect(note.topicId).toBeNull();
  expect(note.tags).toEqual([]);
});

test('under Copilot, the deck and each tag are added or declined on their own', async () => {
  seedDeck(user.id, 'cells', 'Cell Biology');
  seedTags(user.id, 'mine', ['membranes', 'energy']);
  replying({ deckId: 'cells', tags: ['membranes', 'energy'] });
  await openCapture();

  await writeNote();
  await pause(2000);
  await waitFor(() => expect(screen.getByText(askDeck('Cell Biology'))).toBeVisible());
  await press('Add to Cell Biology');
  expect(screen.queryByText(askDeck('Cell Biology'))).toBeNull();
  expect(screen.getByRole('button', { name: 'Deck: Cell Biology' })).toBeVisible();
  await press('Not now, #membranes');
  expect(screen.queryByText(askTag('membranes'))).toBeNull();
  await press('Add #energy');
  expect(screen.queryByText(askTag('energy'))).toBeNull();
  expect(screen.getByRole('button', { name: 'Remove tag energy' })).toBeVisible();
  await save();

  const note = await saved();
  expect(note.topicId).toBe('cells');
  expect(note.tags).toEqual(['energy']);
});

test('under Copilot, a declined deck or tag is not asked about again for the note, and a newly suggested one is', async () => {
  seedDeck(user.id, 'cells', 'Cell Biology');
  seedTags(user.id, 'mine', ['membranes', 'energy', 'organelles']);
  replying({ deckId: 'cells', tags: ['membranes', 'energy'] });
  await openCapture();

  await writeNote();
  await pause(2000);
  await waitFor(() => expect(screen.getByText(askDeck('Cell Biology'))).toBeVisible());
  await press('Not now, Cell Biology deck');
  await press('Not now, #membranes');
  replying({ deckId: 'cells', tags: ['membranes', 'energy', 'organelles'] });
  await type(otherTopic);
  await pause(2000);

  await waitFor(() => expect(screen.getByText(askTag('organelles'))).toBeVisible());
  expect(suggestCalls(null)).toHaveLength(2);
  expect(screen.getByText(askTag('energy'))).toBeVisible();
  expect(screen.queryByText(askTag('membranes'))).toBeNull();
  expect(screen.queryByText(askDeck('Cell Biology'))).toBeNull();
  await save();

  const note = await saved();
  expect(note.topicId).toBeNull();
  expect(note.tags).toEqual([]);
});

test('a pause sends the user’s decks as v2 does, by title and a blank one as Untitled deck, so the API reads the same 200', async () => {
  for (let i = 0; i < 200; i++) seedDeck(user.id, `d${i}`, `Deck ${String(i).padStart(3, '0')}`);
  seedDeck(user.id, 'blank', ' ');
  seedDeck(user.id, 'first', 'Anatomy');
  replying();
  await openCapture();

  await writeNote();
  await pause(2000);
  await waitFor(() => expect(suggestCalls(null)).toHaveLength(1));

  const sent: { id: string; title: string }[] = suggestCalls(null)[0].body.capture.decks;
  expect(sent).toHaveLength(202);
  expect(sent[0]).toEqual({ id: 'first', title: 'Anatomy' });
  expect(sent[1]).toEqual({ id: 'd0', title: 'Deck 000' });
  expect(sent[201]).toEqual({ id: 'blank', title: 'Untitled deck' });
});

test('switching to Autopilot during capture files the note as the AI suggested for its text', async () => {
  seedDeck(user.id, 'cells', 'Cell Biology');
  seedTags(user.id, 'mine', ['membranes']);
  replying({ deckId: 'cells', tags: ['membranes'] });
  await openCapture();

  await writeNote();
  await pause(2000);
  await waitFor(() => expect(screen.getByText(askDeck('Cell Biology'))).toBeVisible());
  await switchMode('autopilot');

  expect(screen.getByRole('button', { name: 'Deck: Cell Biology' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Remove tag membranes' })).toBeVisible();
  expect(screen.queryByText(ASKED)).toBeNull();
});

test('switching to Autopilot during capture files nothing the AI suggested for text since rewritten', async () => {
  seedDeck(user.id, 'cells', 'Cell Biology');
  seedTags(user.id, 'mine', ['membranes']);
  replying({ deckId: 'cells', tags: ['membranes'] });
  await openCapture();

  await writeNote();
  await pause(2000);
  await waitFor(() => expect(screen.getByText(askDeck('Cell Biology'))).toBeVisible());
  network.suggestFails = 502;
  await fireEvent.changeText(screen.getByLabelText('Title'), 'The Treaty of Westphalia');
  await type('The Peace of Westphalia ended the Thirty Years War in 1648.');
  await pause(2000);
  await waitFor(() => expect(suggestCalls(null)).toHaveLength(2));
  await switchMode('autopilot');

  expect(screen.getByRole('button', { name: 'Deck: Ungrouped' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Remove tag membranes' })).toBeNull();
});

test('under Autopilot, a reply for text rewritten and then put back before the next pause files the note once it is back', async () => {
  seedDeck(user.id, 'cells', 'Cell Biology');
  seedTags(user.id, 'mine', ['membranes']);
  replying({ deckId: 'cells', tags: ['membranes'] });
  await openCapture();

  await writeNote();
  await pause(2000);
  await waitFor(() => expect(screen.getByText(askDeck('Cell Biology'))).toBeVisible());
  await type('The Peace of Westphalia ended the Thirty Years War in 1648.');
  await switchMode('autopilot');
  expect(screen.getByRole('button', { name: 'Deck: Ungrouped' })).toBeVisible();
  await type('Mitochondria have two membranes.');

  expect(screen.getByRole('button', { name: 'Deck: Cell Biology' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Remove tag membranes' })).toBeVisible();
  expect(suggestCalls(null)).toHaveLength(1);
});

test('under Autopilot, a pause files the new note in the suggested deck and gives it the suggested tags, asking nothing', async () => {
  setMode('autopilot');
  seedDeck(user.id, 'cells', 'Cell Biology');
  seedTags(user.id, 'mine', ['organelles', 'membranes', 'energy']);
  replying({ deckId: 'cells', tags: ['membranes', 'energy'] });
  await openCapture();

  await writeNote();
  await pause(2000);

  await waitFor(() => expect(screen.getByRole('button', { name: 'Deck: Cell Biology' })).toBeVisible());
  expect(screen.getByRole('button', { name: 'Remove tag membranes' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Remove tag energy' })).toBeVisible();
  expect(screen.queryByText(ASKED)).toBeNull();
  await save();

  const note = await saved();
  expect(note.topicId).toBe('cells');
  expect(note.tags).toEqual(['membranes', 'energy']);
});

test('under Autopilot, a later suggestion leaves the deck the person picked, and adds back no tag they removed', async () => {
  setMode('autopilot');
  seedDeck(user.id, 'cells', 'Cell Biology');
  seedDeck(user.id, 'genetics', 'Genetics');
  seedTags(user.id, 'mine', ['membranes', 'energy', 'organelles']);
  replying({ deckId: 'cells', tags: ['membranes'] });
  await openCapture();

  await press('Add tag');
  await press('Add tag organelles');
  await press('Remove tag organelles');
  await writeNote();
  await pause(2000);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Remove tag membranes' })).toBeVisible());
  await press('Remove tag membranes');
  await press('Deck: Cell Biology');
  await press('Genetics');
  replying({ deckId: 'cells', tags: ['membranes', 'energy', 'organelles'] });
  await type(otherTopic);
  await pause(2000);

  await waitFor(() => expect(screen.getByRole('button', { name: 'Remove tag energy' })).toBeVisible());
  expect(suggestCalls(null)).toHaveLength(2);
  expect(screen.getByRole('button', { name: 'Deck: Genetics' })).toBeVisible();
  expect(screen.queryByText(ASKED)).toBeNull();
  await save();

  const note = await saved();
  expect(note.topicId).toBe('genetics');
  expect(note.tags).toEqual(['energy']);
});

test('typing asks for a deck and tags as often as for links: once, and again only when the note changes substantially', async () => {
  seedDeck(user.id, 'cells', 'Cell Biology');
  seedTags(user.id, 'mine', ['membranes']);
  replying({ deckId: 'cells' });
  network.nearest = () => [];
  await openCapture();

  const sentence = 'The inner membrane folds into cristae to hold more ATP synthase';
  const words = sentence.split(' ');
  for (let i = 1; i <= words.length; i++) {
    await type(words.slice(0, i).join(' '));
    await pause(400);
  }
  await pause(2000);
  await waitFor(() => expect(screen.getByText(askDeck('Cell Biology'))).toBeVisible());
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

test.each([
  ['autopilot', ['organelles', 'energy']],
  ['copilot', ['organelles']],
] as const)('under %s, a deck or tag the user chose before the reply arrives is kept, and not asked about', async (mode, tags) => {
  setMode(mode);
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
  expect(screen.queryByText(askDeck('Cell Biology'))).toBeNull();
  expect(screen.queryByText(askTag('organelles'))).toBeNull();
  await save();

  const note = await saved();
  expect(note.topicId).toBe('genetics');
  expect(note.tags).toEqual(tags);
});

test.each(['autopilot', 'copilot'] as const)('under %s, a suggested deck or tag the user does not have is left out', async (mode) => {
  setMode(mode);
  seedDeck(user.id, 'cells', 'Cell Biology');
  seedDeck(other, 'theirs', 'Their Deck');
  seedTags(user.id, 'mine', ['organelles']);
  seedTags(other, 'their-note', ['secret']);
  replying({ deckId: 'theirs', tags: ['secret', 'organelles'] });
  await openCapture();

  await writeNote();
  await pause(2000);
  await waitFor(() =>
    expect(
      mode === 'autopilot'
        ? screen.getByRole('button', { name: 'Remove tag organelles' })
        : screen.getByText(askTag('organelles')),
    ).toBeVisible(),
  );

  expect(screen.queryByText(/^Add to /)).toBeNull();
  expect(screen.getByRole('button', { name: 'Deck: Ungrouped' })).toBeVisible();
  expect(screen.queryByText(askTag('secret'))).toBeNull();
  expect(screen.queryByRole('button', { name: 'Remove tag secret' })).toBeNull();
  await save();

  const note = await saved();
  expect(note.topicId).toBeNull();
  expect(note.tags).toEqual(mode === 'autopilot' ? ['organelles'] : []);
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

test('a card added on the + screen reopens with its text and Redraft, and asks for nothing until Redraft is tapped', async () => {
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
  await press('Add card');
  await press('Edit flashcard');
  expect(screen.getByLabelText('Front')).toHaveDisplayValue('Front 1');
  expect(screen.getByRole('button', { name: 'Redraft' })).toBeVisible();
  await pause(1000);
  expect(suggestCalls('flashcard')).toHaveLength(1);

  await press('Redraft');
  await waitFor(() => expect(screen.getByLabelText('Front')).toHaveDisplayValue('Front 2'));
  await press('Done');
  await save();

  expect((await saved()).flashcard).toEqual({ front: 'Front 2', back: 'Back 2', hint: '' });
});

const written = { front: 'What folds into cristae?', back: 'The inner membrane', hint: 'Not the outer one' };
const writtenCloze = { title: 'Matrix', text: 'The {{matrix}} holds the Krebs cycle', answers: ['matrix'] };

function seedNote(fields: Record<string, unknown> = {}) {
  createDocument(db, {
    id: 'n-mito',
    userId: user.id,
    contentType: 'note',
    title: 'Mitochondria',
    content: 'Mitochondria have two membranes.',
    tags: [],
    ...fields,
  });
}

async function openNote() {
  await renderRouter('./src/app', { initialUrl: '/note/n-mito' });
  await editorPage();
  fakePauses();
}

const storedNote = () => getDocument(db, user.id, 'n-mito');

test.each(['autopilot', 'copilot'] as const)(
  'under %s, a note’s screen drafts + Flashcard and + Cloze from the note as it is on screen, and files, tags and links nothing',
  async (mode) => {
    setMode(mode);
    seedDeck(user.id, 'cells', 'Cell Biology');
    seedTags(user.id, 'mine', ['organelles']);
    seedNote();
    replying({ deckId: 'cells', tags: ['organelles'] });
    network.nearest = () => ['n-mito'];
    await openNote();

    await fireEvent.changeText(screen.getByLabelText('Title'), 'Mitochondria, the powerhouse');
    await type('Mitochondria have two membranes, and the inner one folds into cristae.');
    await pause(5000);
    await press('Add flashcard');
    await waitFor(() => expect(screen.getByLabelText('Front')).toHaveDisplayValue(flashcard.front));
    expect(screen.getByText(DRAFTED)).toBeVisible();
    expect(suggestCalls('flashcard')).toHaveLength(1);
    expect(suggestCalls('flashcard')[0].body.capture).toEqual({
      noteId: 'n-mito',
      kind: 'flashcard',
      title: 'Mitochondria, the powerhouse',
      content: 'Mitochondria have two membranes, and the inner one folds into cristae.',
      decks: [{ id: 'cells', title: 'Cell Biology' }],
      tags: ['organelles'],
    });
    await press('Add card');
    await press('Add cloze');
    await waitFor(() => expect(screen.getByLabelText('Cloze text')).toHaveDisplayValue(cloze.text));
    expect(suggestCalls('cloze')).toHaveLength(1);
    await press('Add card');
    await pause(5000);

    expect(suggestCalls(null)).toEqual([]);
    expect(linkCalls()).toEqual([]);
    expect(screen.queryByText(ASKED)).toBeNull();
    expect(screen.getByRole('button', { name: 'Deck: Ungrouped' })).toBeVisible();
    await save();
    await waitFor(() => expect(storedNote()?.flashcard).toEqual(flashcard));
    expect(storedNote()?.cloze).toEqual(cloze);
    expect(storedNote()?.topicId).toBeNull();
    expect(storedNote()?.tags).toEqual([]);
  },
);

test('a note’s screen drafts a card only once the note on screen has three words', async () => {
  replying();
  seedNote({ content: 'Organelles.' });
  await openNote();

  await press('Add flashcard');
  await pause(1000);
  expect(screen.queryByRole('button', { name: 'Redraft' })).toBeNull();
  await press('Discard');
  await type('Two membranes.');
  await press('Add flashcard');
  await waitFor(() => expect(screen.getByLabelText('Front')).toHaveDisplayValue(flashcard.front));

  expect(suggestCalls()).toHaveLength(1);
  expect(suggestCalls('flashcard')[0].body.capture).toMatchObject({ title: 'Mitochondria', content: 'Two membranes.' });
});

test('offline, a note’s screen says AI drafting is off and asks for no draft, even once back online', async () => {
  replying();
  seedNote({ flashcard: written });
  setOffline(true);
  await openNote();

  await waitFor(() => expect(screen.getByText(/^Offline\./)).toBeVisible());
  await press('Add cloze');
  await pause(1000);
  expect(screen.queryByRole('button', { name: 'Redraft' })).toBeNull();
  await press('Discard');
  await press('Edit flashcard');
  expect(screen.queryByRole('button', { name: 'Redraft' })).toBeNull();
  await press('Done');

  await act(async () => setOffline(false));
  await waitFor(() => expect(screen.queryByText(/^Offline\./)).toBeNull());
  await press('Add cloze');
  await pause(1000);
  expect(screen.queryByRole('button', { name: 'Redraft' })).toBeNull();
  await press('Discard');
  await press('Edit flashcard');
  expect(screen.queryByRole('button', { name: 'Redraft' })).toBeNull();

  expect(suggestCalls()).toEqual([]);
});

test('a written card on a note’s screen opens with its text and Redraft, and is drafted only when Redraft is tapped', async () => {
  replying();
  seedNote({ flashcard: written });
  await openNote();

  await press('Edit flashcard');
  expect(screen.getByLabelText('Front')).toHaveDisplayValue(written.front);
  expect(screen.getByLabelText('Back')).toHaveDisplayValue(written.back);
  expect(screen.getByRole('button', { name: 'Redraft' })).toBeVisible();
  await pause(5000);
  expect(suggestCalls()).toEqual([]);

  await press('Redraft');
  await waitFor(() => expect(screen.getByLabelText('Front')).toHaveDisplayValue(flashcard.front));
  expect(screen.getByLabelText('Back')).toHaveDisplayValue(flashcard.back);
  expect(suggestCalls()).toHaveLength(1);
  expect(suggestCalls('flashcard')[0].body.capture).toMatchObject({ title: 'Mitochondria', content: 'Mitochondria have two membranes.' });
  await press('Done');
  await save();

  await waitFor(() => expect(storedNote()?.flashcard).toEqual(flashcard));
});

test('Discard, before or after a redraft arrives, leaves the written card as it was before the editor opened', async () => {
  replying();
  seedNote({ flashcard: written, cloze: writtenCloze });
  await openNote();

  await press('Edit flashcard');
  await press('Redraft');
  await waitFor(() => expect(screen.getByLabelText('Front')).toHaveDisplayValue(flashcard.front));
  await press('Discard');
  expect(screen.getByText(written.front)).toBeVisible();

  let release!: () => void;
  network.held = new Promise((resolve) => (release = resolve));
  await press('Edit cloze');
  await press('Redraft');
  await waitFor(() => expect(suggestCalls('cloze')).toHaveLength(1));
  await press('Discard');
  await act(async () => release());
  await pause(1000);
  expect(screen.getByText(writtenCloze.text)).toBeVisible();

  await press('Edit flashcard');
  expect(screen.getByLabelText('Front')).toHaveDisplayValue(written.front);
  expect(screen.getByLabelText('Back')).toHaveDisplayValue(written.back);
  expect(screen.getByLabelText('Hint (optional)')).toHaveDisplayValue(written.hint);
  await press('Done');
  await save();

  await waitFor(() => expect(screen).toHavePathname('/'));
  expect(storedNote()).toMatchObject({ flashcard: written, cloze: writtenCloze });
});

test('a redraft that arrives after the user edited the written card leaves their edits', async () => {
  replying();
  seedNote({ flashcard: written });
  let release!: () => void;
  network.held = new Promise((resolve) => (release = resolve));
  await openNote();

  await press('Edit flashcard');
  await press('Redraft');
  await waitFor(() => expect(suggestCalls('flashcard')).toHaveLength(1));
  await fireEvent.changeText(screen.getByLabelText('Back'), 'The folded inner membrane');
  await act(async () => release());
  await pause(1000);

  expect(screen.getByLabelText('Front')).toHaveDisplayValue(written.front);
  expect(screen.getByLabelText('Back')).toHaveDisplayValue('The folded inner membrane');
  expect(screen.getByText(KEPT)).toBeVisible();
  await press('Done');
  await save();

  await waitFor(() => expect(storedNote()?.flashcard).toEqual({ ...written, back: 'The folded inner membrane' }));
});
