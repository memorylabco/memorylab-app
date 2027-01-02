import type { ReviewRating } from '@memorylab/core';
import { createDocument, saveConnection, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { Dimensions, Platform, TextInput } from 'react-native';

import { openAppDatabase } from './storage/appDatabase';
import { studyAiThreads } from './studyAi/threads';
import { editorPage } from './test/editorPage';
import { acceptIdToken, keyboard, network, setOffline, showKeyboard, user, type AgentRequest } from './test/fakes';
import { act, configure, fireEvent, renderRouter, screen, waitFor, within } from './test/router';
import { signedIn } from './test/signedIn';

// Storage, the editor's page and the agent do their real work here, which a busy machine slows.
configure({ asyncUtilTimeout: 10_000 });
jest.setTimeout(30_000);

const day = 24 * 60 * 60 * 1000;
const inDays = (days: number) => new Date(Date.now() + days * day).toISOString();

let db: Database;
let asked: AgentRequest[];

beforeEach(async () => {
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.delete(content).run();
  await signedIn();
  asked = [];
  network.model = () => '';
  network.agent = (request) => {
    asked.push(request);
    return { tokens: ['Here you are.'] };
  };
});

afterEach(() => jest.restoreAllMocks());

const deck = (id: string, title: string, fields: object = {}) =>
  createDocument(db, { id, userId: user.id, contentType: 'deck', title, ...fields });

/** A note last edited so many days ago, and next due so many days from now. */
function note(id: string, title: string, { edited = 30, due, ...fields }: { edited?: number; due?: number; topicId?: string; content?: string } = {}) {
  const reviewData = due === undefined ? {} : { reviewData: { nextReviewDate: inDays(due) } };
  const now = jest.spyOn(Date, 'now').mockReturnValue(Date.now() - edited * day);
  createDocument(db, {
    id,
    userId: user.id,
    contentType: 'note',
    title,
    content: `All about ${title}.`,
    tags: [],
    ...reviewData,
    ...fields,
  });
  now.mockRestore();
}

const review = (noteId: string, rating: ReviewRating, daysAgo: number) =>
  createDocument(db, {
    id: `review-${noteId}-${daysAgo}`,
    userId: user.id,
    contentType: 'review',
    noteId,
    rating,
    date: inDays(-daysAgo).slice(0, 10),
    reviewedAt: inDays(-daysAgo),
  });

const connect = (fromNoteId: string, toNoteId: string) => saveConnection(db, user.id, { fromNoteId, toNoteId, relation: 'causes' });

async function open(path = '/study-ai') {
  await renderRouter('./src/app', { initialUrl: path });
  jest.useRealTimers();
}

const prompts = () => within(screen.getByLabelText('Suggestions')).getAllByRole('button').map((button) => button.props.accessibilityLabel);
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const field = () => screen.getByLabelText('Message');
const said = () => asked.at(-1)!.messages.at(-1)!.content!;

const own = ['Quiz me on Biology', 'Explain Osmosis simply', 'Sum up my notes on Diffusion', 'Add a note about…'];

function ownNotes() {
  deck('d-bio', 'Biology');
  note('n-osmosis', 'Osmosis', { topicId: 'd-bio', due: -1 });
  note('n-diffusion', 'Diffusion', { topicId: 'd-bio', edited: 1 });
}

test('the suggestions are about the person’s own notes: a quiz, an explanation, a question and a note to add', async () => {
  ownNotes();

  await open();

  expect(prompts()).toEqual(own);
  expect(asked).toEqual([]);
});

test('someone with no notes sees what Study AI does, in examples any student could ask', async () => {
  await open();

  expect(prompts()).toEqual([
    'Explain compound interest simply',
    'How do I remember what I read?',
    'Add the word ubiquitous',
    'Add a note about…',
  ]);
  await press('How do I remember what I read?');
  expect(await screen.findByText('Here you are.')).toBeVisible();
  expect(said()).toBe('How do I remember what I read?');
});

describe('the quiz', () => {
  test('is on the deck with the most notes due, and opens as the deck’s own Quiz me does', async () => {
    deck('d-bio', 'Biology');
    deck('d-rome', 'Rome');
    note('n-osmosis', 'Osmosis', { topicId: 'd-bio', due: -1, edited: 1 });
    note('n-pax', 'Pax Romana', { topicId: 'd-rome', due: -1 });
    note('n-gracchi', 'The Gracchi', { topicId: 'd-rome', due: 0 });
    await open();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Quiz me on Rome' })).toBeEnabled());

    await press('Quiz me on Rome');

    expect(screen).toHavePathname('/quiz');
    expect(await screen.findByRole('header', { name: 'Rome · from 2 notes' })).toBeVisible();
    expect(asked).toEqual([]);
    expect(studyAiThreads(db, user.id)).toEqual([]);
  });

  test('is on the deck used last when no note is due', async () => {
    deck('d-bio', 'Biology');
    deck('d-rome', 'Rome');
    note('n-pax', 'Pax Romana', { topicId: 'd-rome', edited: 2, due: 9 });
    note('n-osmosis', 'Osmosis', { topicId: 'd-bio', edited: 5, due: 9 });

    await open();

    expect(prompts()).toContain('Quiz me on Rome');
  });

  test('is not offered on an archived deck, or one whose notes have no text to ask about', async () => {
    deck('d-old', 'Old exams', { isArchived: true });
    deck('d-words', 'Words');
    note('n-old', 'Paper 1', { topicId: 'd-old', due: -1 });
    note('n-word', 'Laconic', { topicId: 'd-words', due: -1, content: '' });

    await open();

    expect(prompts().filter((prompt) => prompt.startsWith('Quiz me'))).toEqual([]);
  });
});

describe('the explanation', () => {
  test('is of a note found hard, before one that is due', async () => {
    ownNotes();
    note('n-krebs', 'The Krebs cycle', { due: 5 });
    review('n-krebs', 'Hard', 1);

    await open();

    expect(prompts()).toContain('Explain The Krebs cycle simply');
  });

  test('is not of a note found easy since, or of one that isn’t due', async () => {
    note('n-krebs', 'The Krebs cycle', { due: 5 });
    review('n-krebs', 'Hard', 2);
    review('n-krebs', 'Easy', 1);

    await open();

    expect(prompts()).toEqual(['Sum up my notes on The Krebs cycle', 'Add a note about…']);
  });

  test('is asked with the note’s own text', async () => {
    ownNotes();
    await open();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Explain Osmosis simply' })).toBeEnabled());

    await press('Explain Osmosis simply');

    expect(await screen.findByText('Here you are.')).toBeVisible();
    expect(said()).toMatch(/^Explain Osmosis simply\n/);
    expect(said()).toContain('All about Osmosis.');
    expect(screen.queryByText(/^Reading /)).toBeNull();
  });
});

test('a note with connections is asked what it connects to, and one without is summed up', async () => {
  ownNotes();
  connect('n-diffusion', 'n-osmosis');

  await open();

  expect(prompts()).toEqual(['Quiz me on Biology', 'Explain Osmosis simply', 'What connects to Diffusion?', 'Add a note about…']);
});

test('the question is about the note edited last, even when that is the note to explain', async () => {
  note('n-diffusion', 'Diffusion', { edited: 5, due: 9 });
  note('n-osmosis', 'Osmosis', { edited: 1, due: -1 });
  connect('n-osmosis', 'n-diffusion');

  await open();

  expect(prompts()).toEqual(['Explain Osmosis simply', 'What connects to Osmosis?', 'Add a note about…']);
});

test('the note edited last is named however long its title, and one without a title is not', async () => {
  const title = 'Why the electron transport chain needs oxygen at its very end';
  note('n-long', title, { edited: 2 });
  note('n-none', ' ', { edited: 1 });

  await open();

  expect(prompts()).toEqual([`Sum up my notes on ${title}`, 'Add a note about…']);
});

test.each(['ios', 'android'] as const)('on %s at large text, only the middle of a long name can be cut, not the words around it', async (os) => {
  jest.replaceProperty(Platform, 'OS', os);
  const { get } = Dimensions;
  jest.spyOn(Dimensions, 'get').mockImplementation((dim) => (dim === 'window' ? { ...get(dim), width: 390, fontScale: 1.5 } : get(dim)));
  const title = 'Why the electron transport chain needs oxygen II';
  note('n-long', title, { due: -1 });

  await open();

  const row = within(screen.getByRole('button', { name: `Explain ${title} simply` }));
  expect(row.getByText(title).props).toMatchObject({ numberOfLines: 1, ellipsizeMode: 'middle' });
  expect(row.getByText('Explain').props.numberOfLines).toBeUndefined();
  expect(row.getByText('simply').props.numberOfLines).toBeUndefined();
});

describe('Add a note about…', () => {
  // What the phone's field has selected, which focusing a field that has the focus doesn't change.
  let selected: [start: number, end: number];

  beforeEach(() => {
    selected = [0, 0];
    jest.spyOn(TextInput.prototype as unknown as { focus(): void }, 'focus').mockImplementation(() => showKeyboard('field'));
    // React Native's stand-in for the field has no setSelection.
    Object.assign(TextInput.prototype, { setSelection: (start: number, end: number) => (selected = [start, end]) });
  });

  test('puts the cursor after its words each time, wherever the user had moved it', async () => {
    await open();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add a note about…' })).toBeEnabled());
    await press('Add a note about…');
    const after = 'Add a note about '.length;
    await waitFor(() => expect(selected).toEqual([after, after]));
    selected = [0, 5];

    await press('Add a note about…');

    await waitFor(() => expect(selected).toEqual([after, after]));
    expect(field()).toHaveDisplayValue('Add a note about ');
    expect(field().props.selection).toBeUndefined();
  });

  test('starts the message and puts the keyboard up, sending nothing', async () => {
    await open();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add a note about…' })).toBeEnabled());

    await press('Add a note about…');

    expect(field()).toHaveDisplayValue('Add a note about ');
    await waitFor(() => expect(keyboard.for).toBe('field'));
    expect(prompts()).toContain('Add a note about…');
    await fireEvent.changeText(field(), 'Add a note about osmosis');
    expect(asked).toEqual([]);
    await press('Send');
    expect(await screen.findByText('Here you are.')).toBeVisible();
    expect(said()).toBe('Add a note about osmosis');
  });

  test('keeps what was already typed, after its own words, however often it is pressed', async () => {
    await open();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add a note about…' })).toBeEnabled());
    await fireEvent.changeText(field(), 'the Krebs cycle');

    await press('Add a note about…');
    await press('Add a note about…');

    expect(field()).toHaveDisplayValue('Add a note about the Krebs cycle');
  });
});

test('offline, no suggestion can be pressed', async () => {
  ownNotes();
  await open();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Quiz me on Biology' })).toBeEnabled());

  await act(async () => setOffline(true));

  for (const name of own) expect(screen.getByRole('button', { name })).toBeDisabled();
});

describe('opened over a note', () => {
  async function openNote() {
    await open('/deck/d-bio');
    await fireEvent.press(screen.getByRole('link', { name: 'Osmosis' }));
    await editorPage();
    await press('Study AI');
    await screen.findByText(/^Reading Osmosis/);
  }

  test('the suggestions are about that note, and ask what relates to it only if it has connections', async () => {
    ownNotes();
    await openNote();

    expect(prompts()).toEqual(['Explain this note', 'What else do my notes say about this?']);
  });

  test('with connections, one asks which notes relate to it', async () => {
    ownNotes();
    connect('n-osmosis', 'n-diffusion');
    await openNote();

    expect(prompts()).toEqual(['Explain this note', 'Which of my notes relate to this one?']);
  });
});

test('opened over a page, the suggestions are about that page', async () => {
  createDocument(db, { id: 'p-week', userId: user.id, contentType: 'page', title: 'Week 3', content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Cells.' }] }] } });
  await open('/page/p-week');
  await press('Study AI');
  await screen.findByText('Reading Week 3');

  expect(prompts()).toEqual(['Explain this page', 'What do my notes say about this?']);
});
