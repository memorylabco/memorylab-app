import { act, fireEvent, renderRouter, screen, waitFor } from './test/router';

import type { AiMode } from '@memorylab/core';
import {
  allNotes,
  archiveNote,
  changeAiMode,
  createDocument,
  deleteDocument,
  getDocument,
  removeTag,
  updateDocument,
  type Database,
} from '@memorylab/storage';
import { openAppDatabase } from './storage/appDatabase';
import { contentChanged } from './storage/useContent';
import { content } from '@memorylab/storage/schema';
import { editorPage, typeInEditor } from './test/editorPage';
import { acceptIdToken, network, setOffline, user } from './test/fakes';
import { killApp } from './test/killApp';
import { reachesThePhone } from './test/onThePhone';
import { openReport, reportDialog, sendReport } from './test/report';
import { signedIn } from './test/signedIn';

const { openPages }: typeof import('../__mocks__/react-native-webview') = require('react-native-webview');

const other = 'uid-2';

const askDeck = (deck: string) => `Add to ${deck}?`;
const askTag = (tag: string) => `Tag it #${tag}?`;
const askNewTag = (tag: string) => `Tag it #${tag}, a new tag?`;
const ASKED = /^(Add to .*|Tag it #.*)\?$/;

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

// Replies as the API does once it has filtered the model's reply to the kind asked for, with new tags only if asked for.
function replying(fields: { deckId?: string | null; tags?: string[]; newTags?: string[] } = {}) {
  network.suggest = (capture) => ({
    flashcard: capture.kind === 'flashcard' ? flashcard : null,
    cloze: capture.kind === 'cloze' ? cloze : null,
    deckId: fields.deckId ?? null,
    tags: fields.tags ?? [],
    ...(capture.suggestNewTags === true && { newTags: fields.newTags ?? [] }),
  });
}

const suggestCalls = () =>
  network.requests.filter((r) => r.url.pathname.endsWith('/ai/completion') && r.body?.preset === 'capture-suggest' && r.body.capture.kind !== 'pick');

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

async function openCapture(open = () => renderRouter('./src/app', { initialUrl: '/capture' }) as Promise<unknown>) {
  await open();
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

test('capture asks the AI for no card: + Flashcard and + Cloze open empty, and save what the user writes', async () => {
  replying();
  await openCapture();

  await writeNote();
  await pause(2000);
  await waitFor(() => expect(suggestCalls()).toHaveLength(1));
  await press('Add flashcard');
  await pause(1000);
  expect(screen.getByLabelText('Front')).toHaveDisplayValue('');
  expect(screen.getByLabelText('Back')).toHaveDisplayValue('');
  expect(screen.queryByRole('button', { name: 'Redraft' })).toBeNull();
  await fireEvent.changeText(screen.getByLabelText('Front'), 'Why folds?');
  await fireEvent.changeText(screen.getByLabelText('Back'), 'Surface area');
  await press('Add card');
  await press('Add cloze');
  await pause(1000);
  expect(screen.getByLabelText('Cloze text')).toHaveDisplayValue('');
  expect(screen.queryByRole('button', { name: 'Redraft' })).toBeNull();
  await fireEvent.changeText(screen.getByLabelText('Cloze text'), cloze.text);
  await press('Add card');
  await save();

  const note = await saved();
  expect(note.flashcard).toEqual({ front: 'Why folds?', back: 'Surface area', hint: '' });
  expect(note.cloze).toEqual({ title: '', text: cloze.text, answers: cloze.answers });
  expect(suggestCalls()).toHaveLength(1);
  expect(suggestCalls()[0].body.capture).not.toHaveProperty('kind');
});

test('offline, no deck or tags are asked for, and none for that note once back online', async () => {
  seedDeck(user.id, 'cells', 'Cell Biology');
  replying({ deckId: 'cells' });
  setOffline(true);
  await openCapture();

  expect(
    await screen.findByText('Offline. AI suggestions are off. Your note saves on this phone and syncs when you’re back online.'),
  ).toBeVisible();
  await writeNote();
  await pause(5000);

  await act(async () => setOffline(false));
  await waitFor(() => expect(screen.queryByText(/^Offline\./)).toBeNull());
  await type('Mitochondria have two membranes, and the inner one folds into cristae for ATP synthase.');
  await pause(5000);

  expect(suggestCalls()).toEqual([]);
  expect(screen.queryByText(ASKED)).toBeNull();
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
  expect(suggestCalls()).toHaveLength(1);
  expect(suggestCalls()[0].body.capture).toEqual({
    noteId: expect.any(String),
    suggestNewTags: true,
    title: 'Mitochondria',
    content: 'Mitochondria have two membranes.',
    decks: [
      { id: 'cells', title: 'Cell Biology' },
      { id: 'genetics', title: 'Genetics' },
    ],
    tags: ['energy', 'membranes', 'organelles'],
  });
  expect(suggestCalls()[0].body.capture).not.toHaveProperty('kind');
  await save();

  const note = await saved();
  expect(note.id).toBe(suggestCalls()[0].body.capture.noteId);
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
  expect(suggestCalls()).toHaveLength(2);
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
  await waitFor(() => expect(suggestCalls()).toHaveLength(1));

  const sent: { id: string; title: string }[] = suggestCalls()[0].body.capture.decks;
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
  await waitFor(() => expect(suggestCalls()).toHaveLength(2));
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
  expect(suggestCalls()).toHaveLength(1);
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
  expect(suggestCalls()).toHaveLength(2);
  expect(screen.getByRole('button', { name: 'Deck: Genetics' })).toBeVisible();
  expect(screen.queryByText(ASKED)).toBeNull();
  await save();

  const note = await saved();
  expect(note.topicId).toBe('genetics');
  expect(note.tags).toEqual(['energy']);
});

test('under Autopilot, a new note none of the person’s tags fit gets two new ones, and none back once removed', async () => {
  setMode('autopilot');
  replying({ newTags: ['krebs cycle', 'atp'] });
  await openCapture();

  await writeNote();
  await pause(2000);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Remove tag krebs cycle' })).toBeVisible());
  expect(screen.getByRole('button', { name: 'Remove tag atp' })).toBeVisible();
  expect(screen.queryByText(ASKED)).toBeNull();
  await press('Remove tag krebs cycle');
  replying({ newTags: ['krebs cycle', 'chloroplasts'] });
  await type(otherTopic);
  await pause(2000);
  await waitFor(() => expect(suggestCalls()).toHaveLength(2));
  await pause(1000);
  await save();

  expect((await saved()).tags).toEqual(['atp']);
});

test('under Copilot, a new note none of the person’s tags fit is asked about each one as new, and gets only the one added', async () => {
  setMode('copilot');
  replying({ newTags: ['krebs cycle', 'atp'] });
  await openCapture();

  await writeNote();
  await pause(2000);
  await waitFor(() => expect(screen.getByText(askNewTag('krebs cycle'))).toBeVisible());
  expect(screen.queryByRole('button', { name: /^Remove tag/ })).toBeNull();
  await press('Add #krebs cycle');
  expect(screen.getByText(askNewTag('atp'))).toBeVisible();
  await press('Not now, #atp');
  expect(screen.queryByText(ASKED)).toBeNull();
  await save();

  expect((await saved()).tags).toEqual(['krebs cycle']);
});

test('a new note the person gave a tag before the reply came gets no new tag beside it', async () => {
  setMode('autopilot');
  seedDeck(user.id, 'cells', 'Cell Biology');
  replying({ deckId: 'cells', newTags: ['atp', 'krebs cycle'] });
  await openCapture();

  await press('Add tag');
  await fireEvent.changeText(screen.getByLabelText('New tag'), 'atp');
  await fireEvent(screen.getByLabelText('New tag'), 'submitEditing');
  await writeNote();
  await pause(2000);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Deck: Cell Biology' })).toBeVisible());
  await save();

  expect((await saved()).tags).toEqual(['atp']);
});

test('a new note gets the person’s own tag rather than a new near-copy of it', async () => {
  setMode('autopilot');
  seedTags(user.id, 'mine', ['membranes']);
  replying({ newTags: ['membrane', 'atp'] });
  await openCapture();

  await writeNote();
  await pause(2000);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Remove tag membranes' })).toBeVisible());
  await save();

  expect((await saved()).tags).toEqual(['membranes']);
});

test('a new note gets no new tag the person removed from all their notes', async () => {
  setMode('autopilot');
  seedTags(user.id, 'mine', ['krebs cycle']);
  removeTag(db, user.id, 'krebs cycle');
  replying({ newTags: ['krebs cycle', 'atp'] });
  await openCapture();

  await writeNote();
  await pause(2000);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Remove tag atp' })).toBeVisible());
  await save();

  expect((await saved()).tags).toEqual(['atp']);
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
  expect(suggestCalls()).toHaveLength(1);
  expect(linkCalls()).toHaveLength(1);

  await type(`${sentence} too.`);
  await pause(5000);
  expect(suggestCalls()).toHaveLength(1);
  expect(linkCalls()).toHaveLength(1);

  await type('Photosynthesis turns light, water and carbon dioxide into sugar in the chloroplast');
  await pause(2000);
  await waitFor(() => expect(suggestCalls()).toHaveLength(2));
  expect(linkCalls()).toHaveLength(2);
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
  await waitFor(() => expect(suggestCalls()).toHaveLength(1));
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

test.each([
  ['autopilot', ['organelles']],
  ['copilot', []],
] as const)('under %s, a note added from a deck is saved in it and not moved or asked about, while its tags are', async (mode, tags) => {
  setMode(mode);
  seedDeck(user.id, 'cells', 'Cell Biology');
  seedDeck(user.id, 'genetics', 'Genetics');
  seedTags(user.id, 'mine', ['organelles']);
  replying({ deckId: 'cells', tags: ['organelles'] });
  await openCapture(async () => {
    await renderRouter('./src/app', { initialUrl: '/deck/genetics' });
    await press('Note');
  });

  await writeNote();
  await pause(2000);
  const tagHandled = mode === 'autopilot' ? 'Remove tag organelles' : 'Add #organelles';
  await waitFor(() => expect(screen.getByRole('button', { name: tagHandled })).toBeVisible());
  expect(screen.queryByText(askDeck('Cell Biology'))).toBeNull();
  await save();

  const note = await saved();
  expect(note.topicId).toBe('genetics');
  expect(note.tags).toEqual(tags);
});

test('a new note opened for a deck the user does not have starts in none', async () => {
  seedDeck(other, 'theirs', 'Their Deck');
  await openCapture(() => renderRouter('./src/app', { initialUrl: '/capture?deck=theirs' }));

  await writeNote();
  await save();

  expect((await saved()).topicId).toBeNull();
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
  await waitFor(() => expect(suggestCalls()).toHaveLength(1));
  await press('Deck: Ungrouped');
  await press('Cell Biology');
  await save();

  expect((await saved()).topicId).toBe('cells');
  expect(screen).toHavePathname('/');
});

describe('a new note saved within a few seconds of its last word', () => {
  const holdReply = () => {
    let release!: () => void;
    network.heldPath = { path: '/ai/completion', until: new Promise((resolve) => (release = resolve)) };
    return async () => {
      await act(async () => release());
      await settle();
    };
  };
  // Lets a reply that came be read and written.
  const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 300))));

  beforeEach(() => {
    setMode('autopilot');
    seedDeck(user.id, 'cells', 'Cell Biology');
    seedDeck(user.id, 'genetics', 'Genetics');
    seedTags(user.id, 'mine', ['membranes', 'energy']);
    replying({ deckId: 'cells', tags: ['membranes'] });
  });

  test('is filed and tagged under Autopilot, though it was saved straight after the last word', async () => {
    await openCapture();

    await writeNote();
    await save();
    await saved();

    await waitFor(async () => expect(await saved()).toMatchObject({ topicId: 'cells', tags: ['membranes'] }));
    expect(suggestCalls()).toHaveLength(1);
    expect(suggestCalls()[0]!.body.capture).toMatchObject({
      noteId: (await saved()).id,
      title: 'Mitochondria',
      content: 'Mitochondria have two membranes.',
    });
  });

  test('is filed by the reply already on its way as it was saved, without asking again', async () => {
    const reply = holdReply();
    await openCapture();

    await writeNote();
    await pause(2000);
    await waitFor(() => expect(suggestCalls()).toHaveLength(1));
    await save();
    expect(await saved()).toMatchObject({ topicId: null, tags: [] });
    await reply();

    expect(await saved()).toMatchObject({ topicId: 'cells', tags: ['membranes'] });
    expect(suggestCalls()).toHaveLength(1);
  });

  test('is asked about as saved when it was rewritten since the last ask', async () => {
    network.suggest = ({ content }) => ({
      flashcard: null,
      cloze: null,
      deckId: content.includes('Mendel') ? 'genetics' : 'cells',
      tags: [],
      newTags: [],
    });
    const reply = holdReply();
    await openCapture();

    await writeNote();
    await pause(2000);
    await waitFor(() => expect(suggestCalls()).toHaveLength(1));
    await type('Mendel crossed peas and counted what each generation inherited.');
    await save();
    await saved();
    await reply();

    await waitFor(async () => expect((await saved()).topicId).toBe('genetics'));
  });

  test('is asked about no more when it was filed before it was saved, though it was rewritten and put back meanwhile', async () => {
    await openCapture();

    await writeNote();
    await pause(2000);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Deck: Cell Biology' })).toBeVisible());
    await type('Mendel crossed peas and counted what each generation inherited.');
    await type('Mitochondria have two membranes.');
    await save();
    await saved();
    await settle();

    expect(suggestCalls()).toHaveLength(1);
    expect(await saved()).toMatchObject({ topicId: 'cells', tags: ['membranes'] });
  });

  test('is not asked about or filed under Copilot', async () => {
    setMode('copilot');
    await openCapture();

    await writeNote();
    await save();
    await saved();
    await settle();

    expect(suggestCalls()).toEqual([]);
    expect(await saved()).toMatchObject({ topicId: null, tags: [] });
  });

  test('keeps the deck the person picked, here Ungrouped, and is tagged', async () => {
    await openCapture();

    await writeNote();
    await press('Deck: Ungrouped');
    await press('Ungrouped');
    await save();

    await waitFor(async () => expect(await saved()).toMatchObject({ topicId: null, tags: ['membranes'] }));
  });

  test('gets back no tag the person removed before saving it', async () => {
    await openCapture();
    await writeNote();
    await pause(2000);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Remove tag membranes' })).toBeVisible());
    await press('Remove tag membranes');
    await type('Mendel crossed peas and counted what each generation inherited.');

    replying({ deckId: 'cells', tags: ['membranes', 'energy'] });
    await save();

    await waitFor(async () => expect(await saved()).toMatchObject({ topicId: 'cells', tags: ['energy'] }));
  });

  test.each([
    ['it is deleted', (id: string) => void deleteDocument(db, user.id, id)],
    ['it is archived', (id: string) => void archiveNote(db, user.id, id)],
    [
      'it is rewritten',
      (id: string) => void updateDocument(db, user.id, id, { content: 'The Peace of Westphalia ended the Thirty Years War in 1648.' }),
    ],
    ['the person switches to Copilot', () => setMode('copilot')],
  ])('is left as it is when %s before the reply comes', async (_, change) => {
    const reply = holdReply();
    await openCapture();
    await writeNote();
    await save();
    const { id } = await saved();
    await waitFor(() => expect(suggestCalls()).toHaveLength(1));
    change(id);
    const before = getDocument(db, user.id, id);

    await reply();

    expect(getDocument(db, user.id, id)).toEqual(before);
  });

  test('keeps the deck it was moved to before the reply came', async () => {
    const reply = holdReply();
    await openCapture();
    await writeNote();
    await save();
    const { id } = await saved();
    await waitFor(() => expect(suggestCalls()).toHaveLength(1));
    updateDocument(db, user.id, id, { topicId: 'genetics' });

    await reply();

    expect(await saved()).toMatchObject({ topicId: 'genetics', tags: ['membranes'] });
  });

  test('is not sent when the phone was offline while it was written', async () => {
    setOffline(true);
    await openCapture();
    await writeNote();
    await act(async () => setOffline(false));
    await save();
    await saved();
    await settle();

    expect(suggestCalls()).toEqual([]);
    expect(await saved()).toMatchObject({ topicId: null, tags: [] });
  });

  test.each([
    ['saved at once', 0],
    ['left open for a pause first', 5000],
  ])('is not sent when it was written offline and the app closed, then opened again online and %s', async (_, ms) => {
    setOffline(true);
    await openCapture();
    await writeNote();
    await reachesThePhone(db, 'Mitochondria have two membranes.');
    await killApp(db);
    await act(async () => setOffline(false));
    jest.useRealTimers();

    await openCapture();
    expect(screen.getByLabelText('Title')).toHaveDisplayValue('Mitochondria');
    await pause(ms);
    await save();
    await saved();
    await settle();

    expect(suggestCalls()).toHaveLength(0);
    expect(linkCalls()).toHaveLength(0);
    expect(await saved()).toMatchObject({ topicId: null, tags: [] });
  });

  test('stays ungrouped when the AI fails', async () => {
    network.suggestFails = 502;
    await openCapture();
    await writeNote();
    await save();
    await saved();
    await waitFor(() => expect(suggestCalls()).toHaveLength(1));
    await settle();

    expect(await saved()).toMatchObject({ topicId: null, tags: [] });
  });
});

test('replies that arrive after the user left capture are dropped', async () => {
  replying();
  let release!: () => void;
  network.held = new Promise((resolve) => (release = resolve));
  const errors = jest.spyOn(console, 'error');
  await openCapture();

  await writeNote();
  await pause(2000);
  await waitFor(() => expect(suggestCalls()).toHaveLength(1));
  await press('Close');
  await press('Discard');
  await waitFor(() => expect(openPages.size).toBe(0));
  await act(async () => release());
  await pause(2000);

  expect(screen).toHavePathname('/');
  expect(errors).not.toHaveBeenCalled();
  errors.mockRestore();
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
  'under %s, a note’s screen asks the AI nothing: its cards open empty or as written, and it files, tags and links nothing',
  async (mode) => {
    setMode(mode);
    seedDeck(user.id, 'cells', 'Cell Biology');
    seedTags(user.id, 'mine', ['organelles']);
    seedNote({ flashcard: written });
    replying({ deckId: 'cells', tags: ['organelles'] });
    network.nearest = () => ['n-mito'];
    await openNote();

    await fireEvent.changeText(screen.getByLabelText('Title'), 'Mitochondria, the powerhouse');
    await type('Mitochondria have two membranes, and the inner one folds into cristae.');
    await pause(5000);
    await press('Edit flashcard');
    await pause(1000);
    expect(screen.getByLabelText('Front')).toHaveDisplayValue(written.front);
    expect(screen.queryByRole('button', { name: 'Redraft' })).toBeNull();
    await press('Done');
    await press('Add cloze');
    await pause(1000);
    expect(screen.getByLabelText('Cloze text')).toHaveDisplayValue('');
    expect(screen.queryByRole('button', { name: 'Redraft' })).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Cloze text'), writtenCloze.text);
    await fireEvent.changeText(screen.getByLabelText('Title (optional)'), writtenCloze.title);
    await press('Add card');
    await pause(5000);

    expect(suggestCalls()).toEqual([]);
    expect(linkCalls()).toEqual([]);
    expect(screen.queryByText(ASKED)).toBeNull();
    expect(screen.getByRole('button', { name: 'Deck: Ungrouped' })).toBeVisible();
    await save();
    await waitFor(() => expect(storedNote()?.cloze).toEqual(writtenCloze));
    expect(storedNote()?.flashcard).toEqual(written);
    expect(storedNote()?.topicId).toBeNull();
    expect(storedNote()?.tags).toEqual([]);
  },
);

test('offline, a note’s screen shows no AI banner, as it asks the AI nothing', async () => {
  seedNote();
  setOffline(true);
  await openNote();
  await pause(1000);

  expect(screen.queryByText(/^Offline\./)).toBeNull();
});

test('under Copilot, the new tags suggested are reported, and are then still there to add', async () => {
  setMode('copilot');
  replying({ newTags: ['krebs cycle', 'atp'] });
  await openCapture();
  await writeNote();
  await pause(2000);
  await waitFor(() => expect(screen.getByText(askNewTag('krebs cycle'))).toBeVisible());

  await openReport('Report new tags');
  expect(reportDialog().getByText(/The report holds these tags and anything you write here/)).toBeVisible();
  expect(reportDialog().getByText(/No part of your note is sent/)).toBeVisible();
  expect(reportDialog().getByText('#krebs cycle, #atp')).toBeVisible();
  await sendReport();

  expect(network.reports).toEqual([{ kind: 'newTags', answer: '#krebs cycle, #atp' }]);
  await press('Add #krebs cycle');
  await press('Not now, #atp');
  await save();
  expect((await saved()).tags).toEqual(['krebs cycle']);
});

test('under Autopilot, the new tags added are reported until they are removed, and a tag of the person’s own never is', async () => {
  setMode('autopilot');
  replying({ newTags: ['krebs cycle'] });
  await openCapture();
  await writeNote();
  await pause(2000);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Remove tag krebs cycle' })).toBeVisible());
  await press('Add tag');
  await fireEvent.changeText(screen.getByLabelText('New tag'), 'my own');
  await fireEvent(screen.getByLabelText('New tag'), 'submitEditing');

  await openReport('Report new tags');
  await sendReport();

  expect(network.reports).toEqual([{ kind: 'newTags', answer: '#krebs cycle' }]);
  await press('Remove tag krebs cycle');
  expect(screen.queryByRole('button', { name: 'Report new tags' })).toBeNull();
});

test('a suggested tag the person already has can’t be reported, as the AI didn’t write it', async () => {
  setMode('copilot');
  seedTags(user.id, 'mine', ['membranes']);
  replying({ tags: ['membranes'] });
  await openCapture();
  await writeNote();
  await pause(2000);

  await waitFor(() => expect(screen.getByText(askTag('membranes'))).toBeVisible());

  expect(screen.queryByRole('button', { name: 'Report new tags' })).toBeNull();
});
