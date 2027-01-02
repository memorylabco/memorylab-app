import fs from 'node:fs';
import path from 'node:path';
import { initializeReviewData } from '@memorylab/core';
import { allNotes, createDocument, type Database } from '@memorylab/storage';
import { sql } from 'drizzle-orm';
import { Platform } from 'react-native';
import { act, fireEvent, renderRouter, screen, waitFor, within } from './test/router';

import { openAppDatabase } from './storage/appDatabase';
import { content } from '@memorylab/storage/schema';
import { selectInEditor } from './test/editorPage';
import { acceptIdToken, network, speech, user } from './test/fakes';
import { signedIn } from './test/signedIn';

const { openPages }: typeof import('../__mocks__/react-native-webview') = require('react-native-webview');

// What v1's deck page stored for the same input.
const fixtures = path.join(__dirname, '../../core/fixtures/captured-note');
const input = JSON.parse(fs.readFileSync(path.join(fixtures, 'input.json'), 'utf8'));
const webStored = JSON.parse(fs.readFileSync(path.join(fixtures, 'stored.json'), 'utf8'));

let db: Database;

beforeEach(async () => {
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.run(sql`drop trigger if exists full_disk`);
  db.delete(content).run();
  await signedIn();
});

afterEach(() => {
  frozenAt = undefined;
  jest.useRealTimers();
});

let frozenAt: string | undefined;

// Only Date is faked, so the editor's page and React keep their real timers.
function freezeClock(now: string) {
  frozenAt = now;
  jest.useFakeTimers({
    now: new Date(now),
    doNotFake: [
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
      'setTimeout',
      'clearTimeout',
    ],
  });
}

function seedDeck(userId: string, id: string, title: string) {
  createDocument(db, { id, userId, contentType: 'deck', title });
}

function seedNote(userId: string, id: string, tags: string[]) {
  createDocument(db, { id, userId, contentType: 'note', title: id, content: id, tags });
}

async function openCapture() {
  await renderRouter('./src/app', { initialUrl: '/capture' });
  return waitFor(() => {
    const [page] = openPages;
    if (!page?.document.querySelector('.ProseMirror')) throw new Error('The editor has not loaded');
    return page;
  }, { timeout: 5000 });
}

// Types into the editor's page as a keyboard would, through the DOM ProseMirror watches.
async function typeInEditor(text: string) {
  const [page] = openPages;
  const { document } = page;
  await act(async () => {
    const typed = document.createTextNode(text);
    const paragraph = document.querySelector('.ProseMirror p:last-of-type');
    if (paragraph) {
      paragraph.replaceChildren(typed);
    } else {
      const added = document.createElement('p');
      added.append(typed);
      document.querySelector('.ProseMirror')!.append(added);
    }
    const caret = document.createRange();
    caret.setStart(typed, text.length);
    page.getSelection()!.removeAllRanges();
    page.getSelection()!.addRange(caret);
  });
}

const editorText = () => [...openPages][0].document.querySelector('.ProseMirror')!.textContent;

async function save() {
  const button = screen.getByRole('button', { name: 'Save' });
  await waitFor(() => expect(button).toBeEnabled(), { timeout: 5000 });
  // The testing library's waits move a faked clock on.
  if (frozenAt) jest.setSystemTime(new Date(frozenAt));
  await fireEvent.press(button);
}

const savedNotes = () => allNotes(db, user.id);

test('a saved note keeps the title and the markdown typed in the editor, with reviewData from the shared scheduler', async () => {
  freezeClock('2026-03-01T09:00:00.000Z');
  await openCapture();

  await fireEvent.changeText(screen.getByLabelText('Title'), 'Verbs');
  await typeInEditor('ser and estar');
  await save();

  await waitFor(() => expect(savedNotes()).toHaveLength(1));
  expect(savedNotes()[0]).toMatchObject({
    contentType: 'note',
    userId: user.id,
    title: 'Verbs',
    content: 'ser and estar',
    tags: [],
    topicId: null,
    captureMethod: 'written',
    reviewData: JSON.parse(JSON.stringify(initializeReviewData())),
  });
  expect(screen).toHavePathname('/');
});

test('a note saved from Home shows on Home at once', async () => {
  seedDeck(user.id, 'cells', 'Cell Biology');
  await renderRouter('./src/app', { initialUrl: '/' });
  expect(within(screen.getByRole('link', { name: /^Cell Biology/ })).getByText('0 notes')).toBeVisible();

  await fireEvent.press(screen.getByRole('button', { name: 'New note' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Write it myself' }));
  await waitFor(() => expect([...openPages][0]?.document.querySelector('.ProseMirror')).toBeTruthy(), { timeout: 5000 });
  await fireEvent.press(screen.getByRole('button', { name: 'Deck: Ungrouped' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Cell Biology' }));
  await typeInEditor('Cristae');
  await save();

  await waitFor(() => expect(screen).toHavePathname('/'));
  expect(within(screen.getByRole('link', { name: /^Cell Biology/ })).getByText('1 note')).toBeVisible();
});

test('Save stays off until the note has some text', async () => {
  await openCapture();

  await fireEvent.changeText(screen.getByLabelText('Title'), 'Only a title');

  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
});

test('a note with a flashcard and a cloze is stored field for field as the web stores it', async () => {
  freezeClock(input.now);
  seedDeck(user.id, input.deck.id, input.deck.title);
  for (const [i, tag] of input.tags.entries()) seedNote('someone-else', `other-${i}`, [tag]);
  seedNote(user.id, 'tagged', [input.tags[0]]);
  await openCapture();

  await fireEvent.changeText(screen.getByLabelText('Title'), input.title);
  await typeInEditor(input.content);
  await fireEvent.press(screen.getByRole('button', { name: 'Deck: Ungrouped' }));
  await fireEvent.press(screen.getByRole('button', { name: input.deck.title }));
  await fireEvent.press(screen.getByRole('button', { name: 'Add tag' }));
  await fireEvent.press(screen.getByRole('button', { name: `Add tag ${input.tags[0]}` }));
  await fireEvent.press(screen.getByRole('button', { name: 'Add tag' }));
  await fireEvent.changeText(screen.getByLabelText('New tag'), input.tags[1]);
  await fireEvent(screen.getByLabelText('New tag'), 'submitEditing');

  await fireEvent.press(screen.getByRole('button', { name: 'Add flashcard' }));
  await fireEvent.changeText(screen.getByLabelText('Front'), input.flashcard.front);
  await fireEvent.changeText(screen.getByLabelText('Back'), input.flashcard.back);
  await fireEvent.press(screen.getByRole('button', { name: 'Add card' }));

  await fireEvent.press(screen.getByRole('button', { name: 'Add cloze' }));
  await fireEvent.changeText(screen.getByLabelText('Cloze text'), input.cloze.text);
  await fireEvent.press(screen.getByRole('button', { name: 'Add card' }));
  await save();

  await waitFor(() => expect(savedNotes()).toHaveLength(2));
  const saved = savedNotes().find((note) => note.id !== 'tagged')!;
  const { _deleted, ...fields } = saved;
  expect({ ...fields, id: '<id>', userId: '<userId>' }).toEqual({ ...webStored, captureMethod: 'written' });
});

test('the deck picker offers only the signed-in user\'s decks, and a note saved with none is ungrouped', async () => {
  seedDeck(user.id, 'mine', 'Cell Biology');
  seedDeck('someone-else', 'theirs', 'Their Deck');
  createDocument(db, { id: 'topic', userId: user.id, contentType: 'topic', title: 'Biology' });
  await openCapture();

  await fireEvent.press(screen.getByRole('button', { name: 'Deck: Ungrouped' }));

  expect(screen.getByRole('button', { name: 'Cell Biology' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Their Deck' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Biology' })).toBeNull();

  await fireEvent.press(screen.getByRole('button', { name: 'Cell Biology' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Deck: Cell Biology' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Ungrouped' }));
  await typeInEditor('Krebs cycle');
  await save();

  await waitFor(() => expect(savedNotes()).toHaveLength(1));
  expect(savedNotes()[0].topicId).toBeNull();
});

test('the deck picker leaves out archived decks', async () => {
  seedDeck(user.id, 'mine', 'Cell Biology');
  createDocument(db, { id: 'old', userId: user.id, contentType: 'deck', title: 'Old course', isArchived: true });
  await openCapture();

  await fireEvent.press(screen.getByRole('button', { name: 'Deck: Ungrouped' }));

  expect(screen.getByRole('button', { name: 'Cell Biology' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Old course' })).toBeNull();
});

test('tags offered are the signed-in user\'s, and a typed tag is kept as typed, trimmed and once', async () => {
  seedNote(user.id, 'mine', ['organelles', 'Energy']);
  seedNote('someone-else', 'theirs', ['secret']);
  await openCapture();

  await fireEvent.press(screen.getByRole('button', { name: 'Add tag' }));

  expect(screen.getByRole('button', { name: 'Add tag Energy' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Add tag organelles' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Add tag secret' })).toBeNull();

  await fireEvent.changeText(screen.getByLabelText('New tag'), '  Krebs Cycle ');
  await fireEvent(screen.getByLabelText('New tag'), 'submitEditing');
  await fireEvent.press(screen.getByRole('button', { name: 'Add tag' }));
  await fireEvent.changeText(screen.getByLabelText('New tag'), 'Krebs Cycle');
  await fireEvent(screen.getByLabelText('New tag'), 'submitEditing');
  await fireEvent.press(screen.getByRole('button', { name: 'Add tag' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Add tag Energy' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Add tag' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Add tag organelles' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Remove tag organelles' }));
  await typeInEditor('Citric acid');
  await save();

  await waitFor(() => expect(savedNotes()).toHaveLength(2));
  expect(savedNotes().find((note) => note.id !== 'mine')!.tags).toEqual(['Krebs Cycle', 'Energy']);
});

test('a flashcard needs a front and a back, and a cloze needs a blank, before it can be added', async () => {
  await openCapture();

  await fireEvent.press(screen.getByRole('button', { name: 'Add flashcard' }));
  await fireEvent.changeText(screen.getByLabelText('Front'), 'Why folds?');
  expect(screen.getByRole('button', { name: 'Add card' })).toBeDisabled();
  await fireEvent.changeText(screen.getByLabelText('Back'), 'Surface area');
  expect(screen.getByRole('button', { name: 'Add card' })).toBeEnabled();

  await fireEvent.press(screen.getByRole('tab', { name: 'Cloze' }));
  await fireEvent.changeText(screen.getByLabelText('Cloze text'), 'The matrix holds the Krebs cycle');
  expect(screen.getByRole('button', { name: 'Add card' })).toBeDisabled();
});

test('Make blank turns the selected words into a blank', async () => {
  await openCapture();
  await fireEvent.press(screen.getByRole('button', { name: 'Add cloze' }));
  const text = 'The matrix holds the Krebs cycle enzymes';

  await fireEvent.changeText(screen.getByLabelText('Cloze text'), text);
  const start = text.indexOf('Krebs cycle');
  await fireEvent(screen.getByLabelText('Cloze text'), 'selectionChange', {
    nativeEvent: { selection: { start, end: start + 'Krebs cycle'.length } },
  });
  await fireEvent.press(screen.getByRole('button', { name: 'Make blank' }));

  expect(screen.getByLabelText('Cloze text')).toHaveDisplayValue('The matrix holds the {{Krebs cycle}} enzymes');
  expect(screen.getByText('1 blank so far.')).toBeVisible();
});

test('Make blank turns a selected formula with braces in it into one blank', async () => {
  await openCapture();
  await fireEvent.press(screen.getByRole('button', { name: 'Add cloze' }));
  const text = 'Half is $\\frac{1}{2}$ of one';

  await fireEvent.changeText(screen.getByLabelText('Cloze text'), text);
  await fireEvent(screen.getByLabelText('Cloze text'), 'selectionChange', { nativeEvent: { selection: { start: 8, end: 21 } } });
  await fireEvent.press(screen.getByRole('button', { name: 'Make blank' }));

  expect(screen.getByLabelText('Cloze text')).toHaveDisplayValue('Half is {{$\\frac{1}{2}$}} of one');
  expect(screen.getByText('1 blank so far.')).toBeVisible();
  expect(screen.getByText('Half is _____ of one')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Add card' })).toBeEnabled();
});

test('a cloze added to the note shows its blanked formula as the formula, and other blanks as written', async () => {
  await openCapture();
  await fireEvent.press(screen.getByRole('button', { name: 'Add cloze' }));
  await fireEvent.changeText(screen.getByLabelText('Cloze text'), 'Half is {{$\\frac{1}{2}$}} of {{one}}');

  await fireEvent.press(screen.getByRole('button', { name: 'Add card' }));

  expect(await screen.findByText('Half is $\\frac{1}{2}$ of {{one}}')).toBeVisible();
});

test('discarding a new card leaves the note without one', async () => {
  await openCapture();

  await fireEvent.press(screen.getByRole('button', { name: 'Add flashcard' }));
  await fireEvent.changeText(screen.getByLabelText('Front'), 'Why folds?');
  await fireEvent.changeText(screen.getByLabelText('Back'), 'Surface area');
  await fireEvent.press(screen.getByRole('button', { name: 'Discard' }));
  await typeInEditor('Cristae');
  await save();

  await waitFor(() => expect(savedNotes()).toHaveLength(1));
  expect(savedNotes()[0]).not.toHaveProperty('flashcard');
});

test('dictation writes what was heard into the editor, on the device, with no network', async () => {
  network.offline = true;
  await openCapture();
  await typeInEditor('Mitochondria');

  await fireEvent.press(screen.getByRole('button', { name: 'Dictate' }));
  await waitFor(() => expect(screen.getByText('Listening… on-device')).toBeVisible());
  await act(async () => speech.say('have two', false));
  expect(screen.getByText('“have two”')).toBeVisible();
  await act(async () => speech.say('have two membranes'));
  await act(async () => speech.say('and a matrix.'));
  await fireEvent.press(screen.getByRole('button', { name: 'Stop' }));
  await save();

  await waitFor(() => expect(savedNotes()).toHaveLength(1));
  expect(savedNotes()[0].content).toBe('Mitochondria have two membranes and a matrix.');
  expect(speech.startedWith).toEqual([expect.objectContaining({ requiresOnDeviceRecognition: true })]);
  expect(network.requests.filter((r) => !r.url.pathname.includes('/sync/'))).toEqual([]);
});

test('dictation keeps the formatting the user turned on', async () => {
  await openCapture();
  await typeInEditor('Mitochondria');

  await fireEvent.press(screen.getByRole('button', { name: 'Bold' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Dictate' }));
  await waitFor(() => expect(speech.listening).toBe(true));
  await act(async () => speech.say('matter'));
  await fireEvent.press(screen.getByRole('button', { name: 'Stop' }));
  await save();

  await waitFor(() => expect(savedNotes()).toHaveLength(1));
  expect(savedNotes()[0].content).toBe('Mitochondria **matter**');
});

test('a bulleted list is saved as the web writes one', async () => {
  await openCapture();

  await typeInEditor('ser');
  await fireEvent.press(screen.getByRole('button', { name: 'Bulleted list' }));
  await waitFor(() => expect([...openPages][0].document.querySelector('.ProseMirror ul')).not.toBeNull());
  await save();

  await waitFor(() => expect(savedNotes()).toHaveLength(1));
  expect(savedNotes()[0].content).toBe('- ser');
});

const tool = (name: string) => screen.getByRole('button', { name });

test.each([
  ['Italic', '*ser*'],
  ['Heading', '## ser'],
  ['Numbered list', '1. ser'],
  ['Code', '```\nser\n```'],
])('%s formats what is written, shows it is on, and saves as the web writes it', async (name, saved) => {
  await openCapture();
  await typeInEditor('ser');
  await selectInEditor('ser');
  expect(tool(name)).not.toBeSelected();

  await fireEvent.press(tool(name));

  await waitFor(() => expect(tool(name)).toBeSelected());
  await save();
  await waitFor(() => expect(savedNotes()).toHaveLength(1));
  expect(savedNotes()[0].content).toBe(saved);
});

test('pressing a tool that is on takes its formatting off', async () => {
  await openCapture();
  await typeInEditor('ser');
  await fireEvent.press(tool('Heading'));
  await waitFor(() => expect(tool('Heading')).toBeSelected());

  await fireEvent.press(tool('Heading'));

  await waitFor(() => expect(tool('Heading')).not.toBeSelected());
  await save();
  await waitFor(() => expect(savedNotes()).toHaveLength(1));
  expect(savedNotes()[0].content).toBe('ser');
});

test('dictation into a card writes into the field being edited', async () => {
  await openCapture();
  await fireEvent.press(screen.getByRole('button', { name: 'Add cloze' }));
  await fireEvent.changeText(screen.getByLabelText('Cloze text'), 'The matrix holds');

  await fireEvent.press(screen.getByRole('button', { name: 'Dictate' }));
  await waitFor(() => expect(speech.listening).toBe(true));
  await act(async () => speech.say('the Krebs cycle'));

  expect(screen.getByLabelText('Cloze text')).toHaveDisplayValue('The matrix holds the Krebs cycle');
});

describe.each([
  ['the last phrase', 'phrase'],
  ['every phrase', 'session'],
] as const)('on an iPhone, which settles a phrase at each pause and sends %s again when stopped', (_, repeats) => {
  beforeEach(() => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    speech.iosStopRepeats = repeats;
  });
  afterEach(() => jest.restoreAllMocks());

  async function dictate() {
    await fireEvent.press(screen.getByRole('button', { name: 'Dictate' }));
    await waitFor(() => expect(speech.listening).toBe(true));
  }

  async function savedAfterStop() {
    await fireEvent.press(screen.getByRole('button', { name: 'Stop' }));
    await save();
    await waitFor(() => expect(savedNotes()).toHaveLength(1));
    return savedNotes()[0].content;
  }

  test('a phrase spoken before a pause is written once when dictation stops', async () => {
    await openCapture();
    await dictate();
    await act(async () => speech.say('Mitochondria have two membranes.'));

    expect(await savedAfterStop()).toBe('Mitochondria have two membranes.');
  });

  test('phrases spoken between pauses are each written once', async () => {
    await openCapture();
    await dictate();
    await act(async () => speech.say('one'));
    await act(async () => speech.say('two'));

    expect(await savedAfterStop()).toBe('one two');
  });

  test('a phrase still being spoken when dictation stops is written once', async () => {
    await openCapture();
    await dictate();
    await act(async () => speech.say('one'));
    await act(async () => speech.say('two', false));

    expect(await savedAfterStop()).toBe('one two');
  });

  test('a phrase still being spoken when dictation stops keeps its symbols', async () => {
    await openCapture();
    await dictate();
    await act(async () => speech.say('one'));
    await act(async () => speech.say('2 + 2', false));

    expect(await savedAfterStop()).toBe('one 2 + 2');
  });

  test('a phrase said again after a pause, and still being spoken when dictation stops, is written again', async () => {
    await openCapture();
    await dictate();
    await act(async () => speech.say('again'));
    await act(async () => speech.say('again', false));

    expect(await savedAfterStop()).toBe('again again');
  });

  test('a phrase that starts with the words of the one before a pause is written whole', async () => {
    await openCapture();
    await dictate();
    await act(async () => speech.say('one'));
    await act(async () => speech.say('one more', false));

    expect(await savedAfterStop()).toBe('one one more');
  });

  test('a phrase dictated into a card before a pause is written there once', async () => {
    await openCapture();
    await fireEvent.press(screen.getByRole('button', { name: 'Add cloze' }));
    await fireEvent.changeText(screen.getByLabelText('Cloze text'), 'The matrix holds');
    await dictate();
    await act(async () => speech.say('the Krebs cycle'));
    await fireEvent.press(screen.getByRole('button', { name: 'Stop' }));

    expect(screen.getByLabelText('Cloze text')).toHaveDisplayValue('The matrix holds the Krebs cycle');
  });
});

describe('on Android', () => {
  beforeEach(() => jest.replaceProperty(Platform, 'OS', 'android'));
  afterEach(() => jest.restoreAllMocks());

  test('a phrase said again as dictation stops is written again', async () => {
    speech.androidStopPhrase = 'again';
    await openCapture();
    await fireEvent.press(screen.getByRole('button', { name: 'Dictate' }));
    await waitFor(() => expect(speech.listening).toBe(true));
    await act(async () => speech.say('again'));
    await fireEvent.press(screen.getByRole('button', { name: 'Stop' }));
    await save();

    await waitFor(() => expect(savedNotes()).toHaveLength(1));
    expect(savedNotes()[0].content).toBe('again again');
  });
});

test('a card cannot be closed while dictation is still writing into it', async () => {
  await openCapture();
  await fireEvent.press(screen.getByRole('button', { name: 'Add cloze' }));
  await fireEvent.changeText(screen.getByLabelText('Cloze text'), 'The {{matrix}} holds');

  await fireEvent.press(screen.getByRole('button', { name: 'Dictate' }));
  await waitFor(() => expect(speech.listening).toBe(true));

  expect(screen.getByRole('button', { name: 'Add card' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Discard' })).toBeDisabled();
  await fireEvent.press(screen.getByRole('button', { name: 'Stop' }));
  expect(screen.getByRole('button', { name: 'Add card' })).toBeEnabled();
});

test('closing capture while the permission prompt is open never starts the microphone', async () => {
  let answer!: () => void;
  speech.permissionHeld = new Promise((resolve) => {
    answer = resolve;
  });
  await openCapture();

  await fireEvent.press(screen.getByRole('button', { name: 'Dictate' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  await act(async () => answer());

  expect(speech.startedWith).toEqual([]);
  expect(speech.listening).toBe(false);
});

test('a note that fails to save says so, keeps what was written, and can be saved again', async () => {
  db.run(sql`create trigger full_disk before insert on content begin select raise(fail, 'database or disk is full'); end`);
  await openCapture();
  await typeInEditor('Cristae');

  await save();

  expect(await screen.findByRole('alert')).toHaveTextContent('Memory Lab couldn’t save this note. Try again.');
  db.run(sql`drop trigger full_disk`);
  await save();
  await waitFor(() => expect(savedNotes()).toHaveLength(1));
  expect(savedNotes()[0].content).toBe('Cristae');
});

test('with the microphone denied, dictation says so and leaves the note as it was', async () => {
  speech.permission = 'denied';
  await openCapture();
  await typeInEditor('Mitochondria');

  await fireEvent.press(screen.getByRole('button', { name: 'Dictate' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Memory Lab can’t hear you. Allow the microphone and speech recognition for Memory Lab in Settings.',
  );
  expect(speech.listening).toBe(false);
  expect(editorText()).toBe('Mitochondria');
});

test('a phone without on-device recognition is told so, and nothing is sent to be recognised', async () => {
  speech.onDevice = false;
  await openCapture();

  await fireEvent.press(screen.getByRole('button', { name: 'Dictate' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'This phone can’t recognise English (US) offline, so dictation is off. Pick another language in Profile, under Dictation language.',
  );
  expect(speech.startedWith).toEqual([]);
});
