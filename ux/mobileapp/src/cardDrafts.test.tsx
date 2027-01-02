import type { Card } from '@memorylab/core';
import { allNotes, answerAi, changeAiMode, createDocument, deleteDocument, getDocument, keepDraft, updateDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { sql } from 'drizzle-orm';

import { openAppDatabase } from './storage/appDatabase';
import { contentWritten } from './storage/useContent';
import { editorPage, typeInEditor } from './test/editorPage';
import { acceptIdToken, network, setOffline, user, type AgentReply } from './test/fakes';
import { killApp } from './test/killApp';
import { reachesThePhone } from './test/onThePhone';
import { openReport, sendReport } from './test/report';
import { act, configure, fireEvent, renderRouter, screen, waitFor, within } from './test/router';
import { signedIn } from './test/signedIn';

configure({ asyncUtilTimeout: 10_000 });
jest.setTimeout(30_000);

const capital = { title: 'Capital of Australia', content: 'Canberra, not Sydney.' };
const flashcard = { front: 'What is the capital of Australia?', back: 'Canberra', hint: 'Not Sydney' };
const cloze = { title: 'Australia', text: 'The capital of Australia is {{Canberra}}.', answers: ['Canberra'] };
const own = { front: 'Capital?', back: 'Canberra', hint: '' };

let db: Database;

beforeEach(async () => {
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.run(sql`drop trigger if exists full_disk`);
  db.delete(content).run();
  await signedIn();
  network.suggest = () => ({ flashcard: null, cloze: null, deckId: 'places', tags: [], newTags: [] });
  network.draft = ({ kind }) => (kind === 'cloze' ? { cloze } : { flashcard });
  createDocument(db, { id: 'places', userId: user.id, contentType: 'deck', title: 'Places' });
});

const asked = () =>
  network.requests.filter(({ body }) => body?.preset === 'capture-suggest' && body.capture.kind).map(({ body }) => body.capture);
const note = (id = 'n1') => getDocument(db, user.id, id);
const made = () => allNotes(db, user.id).find((doc) => doc.title === capital.title);
const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));
const line = () => screen.queryByRole('button', { name: /drafted for revision/ });
const findLine = (kind: 'Flashcard' | 'Cloze') => screen.findByRole('button', { name: `${kind} drafted for revision. See it` });
// Long enough for a request the app shouldn't send, or a reply it should drop, to have shown.
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 200)));

const seedNote = (fields: Record<string, unknown> = {}) =>
  createDocument(db, { id: 'n1', userId: user.id, contentType: 'note', ...capital, tags: [], topicId: null, ...fields });

const change = (write: () => void) =>
  act(async () => {
    write();
    contentWritten();
  });

/** A draft of the open note arriving, as one asked for when it was saved does. */
const comes = (card: Card) => change(() => keepDraft(db, user.id, 'n1', capital, card));

/** Keeps the AI's replies back until released. */
function holdReplies() {
  let release!: () => void;
  network.heldPath = { path: '/ai/completion', until: new Promise<void>((resolve) => (release = resolve)) };
  return async () => {
    network.heldPath = undefined;
    await act(async () => release());
    await settle();
  };
}

async function openCapture({ aiOff = false } = {}) {
  await renderRouter('./src/app', { initialUrl: '/' });
  jest.useRealTimers();
  await press('New note');
  if (!aiOff) await press('Write it myself');
  await editorPage();
}

async function openNote() {
  await renderRouter('./src/app', { initialUrl: '/note/n1' });
  await editorPage();
  jest.useRealTimers();
}

async function save() {
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
  await press('Save');
}

async function capture(beforeSave?: () => Promise<void>) {
  await openCapture();
  await fireEvent.changeText(screen.getByLabelText('Title'), capital.title);
  await typeInEditor(capital.content);
  await beforeSave?.();
  await save();
  await waitFor(() => expect(made()).toBeDefined());
}

async function addFlashcard() {
  await press('Add flashcard');
  await fireEvent.changeText(screen.getByLabelText('Front'), own.front);
  await fireEvent.changeText(screen.getByLabelText('Back'), own.back);
}

describe('a new note saved with no card', () => {
  test.each(['autopilot', 'copilot'] as const)('closes at once, and is given the card the AI picks once that comes, under %s', async (mode) => {
    changeAiMode(db, user.id, mode);
    const release = holdReplies();

    await capture();

    await waitFor(() => expect(screen).toHavePathname('/'));
    await waitFor(() => expect(asked()).toEqual([{ kind: 'pick', noteId: made()!.id, ...capital, decks: [], tags: [] }]));
    expect(made()?.flashcard).toBeUndefined();
    await release();
    expect(made()?.flashcard).toEqual(flashcard);
  });

  test('is given a cloze when the AI picks one', async () => {
    network.draft = () => ({ cloze });
    await capture();
    await waitFor(() => expect(made()?.cloze).toEqual(cloze));
  });

  test('stays plain when the AI picks none', async () => {
    network.draft = () => ({});
    await capture();
    await waitFor(() => expect(asked()).toHaveLength(1));
    await settle();
    expect(made()).toMatchObject(capital);
    expect(made()?.flashcard ?? made()?.cloze).toBeUndefined();
  });

  test.each([
    ['an API from before it could pick a card', () => (network.draft = undefined)],
    ['a draft that fails', () => (network.draftFails = 502)],
  ])('is filed as ever, with no card and no error, by %s', async (_what, set) => {
    changeAiMode(db, user.id, 'autopilot');
    set();

    await capture();

    await waitFor(() => expect(made()?.topicId).toBe('places'));
    await waitFor(() => expect(asked()).toHaveLength(1));
    await settle();
    expect(made()?.flashcard).toBeUndefined();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('is never sent when the phone was offline as it was written', async () => {
    await openCapture();
    await act(async () => setOffline(true));
    await screen.findByText(/^Offline\./);
    await fireEvent.changeText(screen.getByLabelText('Title'), capital.title);
    await typeInEditor(capital.content);
    await act(async () => setOffline(false));
    await save();
    await waitFor(() => expect(made()).toBeDefined());
    await settle();
    expect(asked()).toEqual([]);
  });

  test('is never sent while AI is off', async () => {
    answerAi(db, user.id, false);
    await openCapture({ aiOff: true });
    await fireEvent.changeText(screen.getByLabelText('Title'), capital.title);
    await typeInEditor(capital.content);
    await save();
    await waitFor(() => expect(made()).toBeDefined());
    await settle();

    expect(asked()).toEqual([]);
  });

  test.each([
    ['deleted', (id: string) => deleteDocument(db, user.id, id)],
    ['rewritten', (id: string) => updateDocument(db, user.id, id, { content: 'Wellington is the capital of New Zealand, and the windiest city.' })],
    ['given a card', (id: string) => updateDocument(db, user.id, id, { flashcard: own })],
  ])('is left as it is when it was %s before the draft comes', async (_how, edit) => {
    const release = holdReplies();
    await capture();
    await waitFor(() => expect(asked()).toHaveLength(1));
    const { id } = made()!;
    await change(() => edit(id));
    const before = note(id);

    await release();

    expect(note(id)).toEqual(before);
  });
});

test('a new note saved with its own card is asked about no card', async () => {
  await capture(async () => {
    await addFlashcard();
    await press('Add card');
  });
  await settle();

  expect(asked()).toEqual([]);
  expect(made()?.flashcard).toEqual(own);
});

test('a note made with only a title is given a card once its text is saved', async () => {
  seedNote({ content: '' });
  await openNote();
  await typeInEditor(capital.content);
  await save();

  await waitFor(() => expect(note()?.flashcard).toEqual(flashcard));
});

test.each([
  ['and still open', async () => {}],
  [
    'and opened again after the app closed',
    async () => {
      await reachesThePhone(db, capital.content);
      await killApp(db);
      await openNote();
    },
  ],
])('a note made with only a title is never sent when the phone was offline as its text was written, %s', async (_how, between) => {
  seedNote({ content: '' });
  await openNote();
  await act(async () => setOffline(true));
  await typeInEditor(capital.content);
  await act(async () => setOffline(false));
  await between();
  await save();
  await waitFor(() => expect(note()?.content).toBe(capital.content));
  await settle();

  expect(asked()).toEqual([]);
});

test('a note that had text is asked about no card when it is edited', async () => {
  seedNote();
  await openNote();
  await typeInEditor('Canberra is the capital, not Sydney, nor Melbourne, which was the seat of government until 1927.');
  await save();
  await waitFor(() => expect(note()?.content).toMatch(/1927/));
  await settle();

  expect(asked()).toEqual([]);
});

test('an answer saved as a note is given a card, and Undo still takes it back', async () => {
  network.model = () => capital.title;
  network.agent = (): AgentReply => ({ tokens: [capital.content] });
  await renderRouter('./src/app', { initialUrl: '/' });
  jest.useRealTimers();
  await press('New note');
  await fireEvent.changeText(await screen.findByLabelText('Message'), 'What is the capital?');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled());
  await press('Send');
  await screen.findByRole('button', { name: capital.title });
  await fireEvent.press(await screen.findByRole('button', { name: 'Save as note' }));
  await editorPage();
  await save();

  await screen.findByText('Saved as a note');
  await waitFor(() => expect(made()?.flashcard).toEqual(flashcard));
  await press('Undo');
  await screen.findByRole('button', { name: 'Save as note' });
  expect(made()).toBeUndefined();
});

describe('a note with a draft', () => {
  const drafted = () => seedNote({ flashcard, draftedCard: { flashcard } });

  test('shows it as one line, which opens to the whole card and closes again', async () => {
    drafted();
    await openNote();

    expect(screen.getByText('Cards · 1')).toBeVisible();
    expect(screen.queryByText(flashcard.front)).toBeNull();
    await fireEvent.press(await findLine('Flashcard'));
    expect(screen.getByText(flashcard.front)).toBeVisible();
    expect(screen.getByText('Canberra')).toBeVisible();
    expect(screen.getByText('Not Sydney')).toBeVisible();

    await press(/drafted for revision/);
    expect(screen.queryByText(flashcard.front)).toBeNull();
  });

  test('shows it when it comes while the note is open, keeps the title being written, and keeps both on Save', async () => {
    seedNote();
    await openNote();
    await fireEvent.changeText(screen.getByLabelText('Title'), 'Capital of Australia!');

    await comes({ flashcard });

    await findLine('Flashcard');
    await save();
    await waitFor(() => expect(note()?.title).toBe('Capital of Australia!'));
    expect(note()?.flashcard).toEqual(flashcard);
  });

  test('asks about no unsaved changes when it came while the note was open and nothing was written', async () => {
    seedNote();
    await openNote();
    await comes({ flashcard });
    await findLine('Flashcard');

    await press('Close');

    expect(screen.queryByText('Discard your changes?')).toBeNull();
    await waitFor(() => expect(screen).toHavePathname('/'));
  });

  test('gives way to a card you were writing when it came', async () => {
    seedNote();
    await openNote();
    await addFlashcard();
    await comes({ cloze: { title: cloze.title, text: cloze.text } });
    await press('Add card');
    expect(line()).toBeNull();
    await save();

    await waitFor(() => expect(note()?.flashcard).toEqual(own));
    expect(note()?.cloze).toBeUndefined();
  });

  test('makes the card yours once you edit it and save', async () => {
    drafted();
    await openNote();
    await fireEvent.press(await findLine('Flashcard'));
    await press('Edit');
    await fireEvent.changeText(screen.getByLabelText('Back'), 'Canberra, in the ACT');
    await press('Done');

    expect(line()).toBeNull();
    expect(screen.getByRole('button', { name: 'Edit flashcard' })).toBeVisible();
    await save();
    await waitFor(() => expect(note()?.flashcard).toEqual({ ...flashcard, back: 'Canberra, in the ACT' }));
  });

  test('is a plain note at once when you remove it, and keeps what else you were writing', async () => {
    drafted();
    await openNote();
    await fireEvent.changeText(screen.getByLabelText('Title'), 'Canberra');
    await fireEvent.press(await findLine('Flashcard'));
    await press('Remove');

    expect(note()?.flashcard).toBeUndefined();
    await waitFor(() => expect(line()).toBeNull());
    expect(screen.getByRole('button', { name: 'Add flashcard' })).toBeVisible();
    expect(screen.getByLabelText('Title')).toHaveDisplayValue('Canberra');
    await save();
    await waitFor(() => expect(note()?.title).toBe('Canberra'));
    expect(note()?.flashcard).toBeUndefined();
  });

  test('has it rewritten as the same kind, or as the other', async () => {
    drafted();
    network.draft = ({ kind }) => (kind === 'cloze' ? { cloze } : { flashcard: { ...flashcard, front: 'Which city is Australia’s capital?' } });
    await openNote();
    await fireEvent.press(await findLine('Flashcard'));

    await press('Rewrite');
    await screen.findByText('Which city is Australia’s capital?');
    expect(asked()).toEqual([{ kind: 'flashcard', noteId: 'n1', ...capital, decks: [], tags: [] }]);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Make it a cloze' })).toBeEnabled());

    await press('Make it a cloze');
    await screen.findByRole('button', { name: /^Cloze drafted for revision/ });
    expect(note()?.cloze).toEqual(cloze);
    expect(note()?.flashcard).toBeUndefined();
    expect(screen.getByRole('button', { name: 'Make it a flashcard' })).toBeVisible();
  });

  test.each([
    ['fails', () => (network.draftFails = 502)],
    ['has no card of that kind', () => (network.draft = () => ({}))],
  ])('keeps its card, and says so beside it, when a rewrite %s', async (_how, set) => {
    drafted();
    set();
    await openNote();
    await fireEvent.press(await findLine('Flashcard'));

    await press('Make it a cloze');

    expect(await screen.findByText('Memory Lab couldn’t rewrite it. Try again.')).toBeVisible();
    expect(screen.getByText(flashcard.front)).toBeVisible();
    expect(note()?.flashcard).toEqual(flashcard);
  });

  test('can have it edited or removed offline, but not rewritten', async () => {
    drafted();
    await openNote();
    await fireEvent.press(await findLine('Flashcard'));
    await act(async () => setOffline(true));

    await waitFor(() => expect(screen.getByRole('button', { name: 'Rewrite' })).toBeDisabled());
    expect(screen.getByRole('button', { name: 'Make it a cloze' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Remove' })).toBeEnabled();
  });

  test('can have it edited or removed with AI off, which says why it can’t be rewritten and can be turned on there', async () => {
    drafted();
    answerAi(db, user.id, false);
    await openNote();
    await fireEvent.press(await findLine('Flashcard'));

    expect(screen.getByText('AI is off, so it can’t rewrite this.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Rewrite' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Make it a cloze' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Remove' })).toBeEnabled();

    // Quiz me says so too, further down.
    await fireEvent.press(screen.getAllByRole('button', { name: 'Turn on AI' })[0]);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Rewrite' })).toBeEnabled());
  });

  test('can have it reported', async () => {
    drafted();
    await openNote();
    await fireEvent.press(await findLine('Flashcard'));

    await openReport('Report card');
    await sendReport();

    expect(network.reports).toEqual([{ kind: 'answer', answer: 'What is the capital of Australia?\n\nCanberra\n\nNot Sydney' }]);
  });

  test('takes the card another device gave it in place of the draft, rather than saving the draft over it', async () => {
    drafted();
    await openNote();
    await findLine('Flashcard');
    await change(() => updateDocument(db, user.id, 'n1', { flashcard: own }));
    await waitFor(() => expect(line()).toBeNull());

    await fireEvent.changeText(screen.getByLabelText('Title'), 'Canberra');
    await save();

    await waitFor(() => expect(note()?.title).toBe('Canberra'));
    expect(note()?.flashcard).toEqual(own);
  });
});
