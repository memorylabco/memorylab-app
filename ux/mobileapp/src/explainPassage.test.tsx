import { createDocument, createNote, getDocument, updateDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';

import { openAppDatabase } from './storage/appDatabase';
import { studyAiThreads } from './studyAi/threads';
import { editorPage, editorText, selectInEditor, tapEditor, typeAtCursor } from './test/editorPage';
import { acceptIdToken, network, setOffline, user, type AgentRequest } from './test/fakes';
import { killApp } from './test/killApp';
import { act, configure, fireEvent, renderRouter, screen, waitFor, within } from './test/router';
import { signedIn } from './test/signedIn';

// Storage, the editor's page and the agent do their real work here, which a busy machine slows.
configure({ asyncUtilTimeout: 10_000 });
jest.setTimeout(30_000);

const passage = 'Water crosses a membrane';
const text = `${passage} towards salt.`;

let db: Database;
const asked: AgentRequest[] = [];
const completions: { preset: string; prompt: string }[] = [];

beforeEach(async () => {
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.delete(content).run();
  await signedIn();
  createNote(db, user.id, 'osmosis', { title: 'Osmosis', content: text, tags: [], topicId: null });
  asked.length = 0;
  completions.length = 0;
  network.model = (preset, prompt) => {
    completions.push({ preset, prompt });
    return '';
  };
  const answers = ['Salt pulls water through.', 'Think of a sieve.', 'Water potential falls.', 'It evens out.'];
  network.agent = (request) => {
    asked.push(request);
    return { tokens: [answers[asked.length - 1]] };
  };
});

const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.press(button(name));
const level = (name: string) => screen.getByRole('radio', { name });
const said = () => asked.at(-1)!.messages.at(-1)!.content!;

async function open(initialUrl = '/note/osmosis') {
  await renderRouter('./src/app', { initialUrl });
  await editorPage();
  jest.useRealTimers();
  await tapEditor();
}

async function explain(selected = passage) {
  await selectInEditor(selected);
  await waitFor(() => expect(button('Explain')).toBeEnabled());
  await press('Explain');
  await waitFor(() => expect(screen).toHavePathname('/study-ai'));
}

test('Explain is off until text is selected, then has Study AI explain it, and closes back to the note as it was', async () => {
  await open();
  expect(button('Explain')).toBeDisabled();
  await typeAtCursor(' It is called osmosis.');

  await explain();

  const conversation = within(await screen.findByLabelText('Conversation'));
  expect(await conversation.findByText('Salt pulls water through.')).toBeVisible();
  expect(conversation.getByText(`Explain this passage from “Osmosis”:\n\n“${passage}”`)).toBeVisible();
  expect(said()).toContain(`“${passage}”`);
  expect(said()).toContain('[Osmosis] (note, id: osmosis)');
  expect(said()).toContain('It is called osmosis.');
  expect(studyAiThreads(db, user.id).map(({ name }) => name)).toEqual(['Explain: Water crosses a membrane']);
  await press('Close');
  expect(screen).toHavePathname('/note/osmosis');
  expect(editorText()).toBe(`${text} It is called osmosis.`);
  expect(getDocument(db, user.id, 'osmosis')).toMatchObject({ content: text });
});

test('Simpler, Deeper and Standard explain it again in the same conversation, which shows the level it is at', async () => {
  await open();
  await explain();
  await screen.findByText('Salt pulls water through.');
  expect(level('Standard')).toBeChecked();

  await fireEvent.press(level('Simpler'));
  await screen.findByText('Think of a sieve.');
  expect(said()).toMatch(/^Explain it again more simply/);
  expect(level('Simpler')).toBeChecked();
  expect(level('Standard')).not.toBeChecked();

  await fireEvent.press(level('Deeper'));
  await screen.findByText('Water potential falls.');
  expect(said()).toMatch(/^Explain it again in more depth/);
  expect(level('Deeper')).toBeChecked();

  await fireEvent.press(level('Standard'));
  await screen.findByText('It evens out.');
  expect(said()).toMatch(/^Explain it again at a standard level/);
  expect(level('Standard')).toBeChecked();
  expect(studyAiThreads(db, user.id)).toHaveLength(1);
});

test('the level it is at is not asked for again', async () => {
  await open();
  await explain();
  await screen.findByText('Salt pulls water through.');

  await fireEvent.press(level('Standard'));
  await fireEvent.press(level('Simpler'));
  await screen.findByText('Think of a sieve.');

  expect(asked).toHaveLength(2);
});

test('Quiz me on this quizzes on the passage, and ending the quiz goes back to its explanation', async () => {
  await open();
  await explain();
  await screen.findByText('Salt pulls water through.');

  await press('Quiz me on this');

  expect(await screen.findByRole('header', { name: 'Osmosis · from your selection' })).toBeVisible();
  const quiz = () => completions.filter(({ preset }) => preset === 'quiz-questions');
  await waitFor(() => expect(quiz()).toHaveLength(1));
  expect(JSON.parse(quiz()[0].prompt).material).toMatchObject([{ id: 'osmosis', content: passage }]);
  await press('End quiz');
  expect(screen).toHavePathname('/study-ai');
  expect(screen.getByText('Salt pulls water through.')).toBeVisible();
});

test('a passage with percent signs and quotes reaches the quiz as it was written', async () => {
  const written = 'What do %20, 1+1 and %22 mean in "a b"?';
  updateDocument(db, user.id, 'osmosis', { content: written });
  await open();
  await explain(written);
  await screen.findByText('Salt pulls water through.');

  await press('Quiz me on this');

  await screen.findByRole('header', { name: 'Osmosis · from your selection' });
  const quiz = () => completions.filter(({ preset }) => preset === 'quiz-questions');
  await waitFor(() => expect(quiz()).toHaveLength(1));
  expect(JSON.parse(quiz()[0].prompt).material).toMatchObject([{ content: written }]);
});

test.each([
  ['part of a link, and no more of it', 'Krebs', undefined, 'Krebs'],
  ['a link whole, without its brackets', 'The ', ' starts', 'The Krebs cycle starts'],
  ['more than one paragraph', 'starts', 'It ends', 'starts.\nIt ends'],
])('the passage is the text selected: %s', async (_, from, to, quoted) => {
  updateDocument(db, user.id, 'osmosis', { content: 'The [[krebs|Krebs cycle]] starts.\n\nIt ends.' });
  await open();
  await selectInEditor(from, to);
  await waitFor(() => expect(button('Explain')).toBeEnabled());

  await press('Explain');

  expect(await screen.findByText(`Explain this passage from “Osmosis”:\n\n“${quoted}”`)).toBeVisible();
  await screen.findByText('Salt pulls water through.');
});

test('an explanation opened again from the earlier conversations still offers its levels and a quiz', async () => {
  await open();
  await explain();
  await screen.findByText('Salt pulls water through.');
  await press('Close');
  await press('Study AI');
  await press('Study AI');
  const earlier = within(await screen.findByLabelText('Earlier conversations'));

  await fireEvent.press(earlier.getByRole('button', { name: /^Explain: Water crosses a membrane/ }));

  await screen.findByText('Salt pulls water through.');
  expect(level('Standard')).toBeChecked();
  expect(button('Quiz me on this')).toBeEnabled();
});

test('another conversation offers no levels', async () => {
  await open();
  await press('Study AI');
  await screen.findByText('Reading Osmosis');
  await fireEvent.changeText(screen.getByLabelText('Message'), 'Explain this');
  await press('Send');

  await screen.findByText('Salt pulls water through.');
  expect(screen.queryByRole('radio', { name: 'Simpler' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Quiz me on this' })).toBeNull();
});

test('text in a new note, not saved yet, is explained too, and is still there on the way back', async () => {
  await open('/capture');
  await fireEvent.changeText(screen.getByLabelText('Title'), 'Tides');
  await typeAtCursor('The Moon pulls the sea.');

  await explain('The Moon pulls');

  await screen.findByText('Salt pulls water through.');
  expect(screen.getByText('Explain this passage from “Tides”:\n\n“The Moon pulls”')).toBeVisible();
  await press('Close');
  expect(screen).toHavePathname('/capture');
  expect(screen.getByLabelText('Title')).toHaveDisplayValue('Tides');
  expect(editorText()).toBe('The Moon pulls the sea.');
});

test('a message left unsent over a new note is there once the app has been closed, and not over the next note', async () => {
  await open('/capture');
  await typeAtCursor('The Moon pulls the sea.');
  await explain('The Moon pulls');
  await screen.findByText('Salt pulls water through.');
  await fireEvent.changeText(screen.getByLabelText('Message'), 'How about the Sun?');

  await killApp(db);
  await open('/capture');
  expect(editorText()).toBe('The Moon pulls the sea.');
  await explain('The Moon pulls');
  await screen.findByText('Think of a sieve.');
  expect(screen.getByLabelText('Message')).toHaveDisplayValue('How about the Sun?');

  await press('Close');
  await press('Close');
  await press('Discard');
  await open('/capture');
  await typeAtCursor('Plants eat light.');
  await explain('Plants');
  await screen.findByText('Water potential falls.');
  expect(screen.getByLabelText('Message')).toHaveDisplayValue('');
});

test('Explain is off while offline', async () => {
  await open();
  await selectInEditor(passage);
  await waitFor(() => expect(button('Explain')).toBeEnabled());

  await act(async () => setOffline(true));

  expect(button('Explain')).toBeDisabled();
});

test('an explanation that fails is put in the message field, to be sent again as one', async () => {
  const answer = network.agent;
  network.agent = undefined;
  await open();
  await explain();
  await screen.findByText('Study AI couldn’t answer. Try again.');
  expect(screen.queryByRole('radio', { name: 'Simpler' })).toBeNull();

  network.agent = answer;
  await press('Send');

  await screen.findByText('Salt pulls water through.');
  expect(level('Standard')).toBeChecked();
  expect(studyAiThreads(db, user.id).map(({ name }) => name)).toEqual(['Explain: Water crosses a membrane']);
});

test('text already asked about in Ask AI is still what its rewrite replaces', async () => {
  network.model = () => 'Water moves.';
  await open();
  await selectInEditor('towards salt');
  await waitFor(() => expect(button('Ask AI')).toBeEnabled());
  await press('Ask AI');
  const panel = within(await screen.findByTestId('ask-ai'));
  await explain();
  await screen.findByText('Salt pulls water through.');
  await press('Close');

  await fireEvent.press(panel.getByRole('button', { name: 'Simplify' }));
  await waitFor(() => expect(panel.getByRole('button', { name: 'Replace' })).toBeEnabled());
  await fireEvent.press(panel.getByRole('button', { name: 'Replace' }));

  await waitFor(() => expect(editorText()).toBe(`${passage} Water moves..`));
});

test('a note edited while revising has no Explain, as Study AI doesn’t open over a session', async () => {
  createDocument(db, {
    id: 'due',
    userId: user.id,
    contentType: 'note',
    title: 'Due',
    content: text,
    reviewData: { nextReviewDate: '2020-01-01T00:00:00.000Z' },
  });
  await renderRouter('./src/app', { initialUrl: '/revision?note=due&card=recall' });
  await press('Show note');
  await press('Edit note');
  await editorPage();

  expect(button('Ask AI')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Explain' })).toBeNull();
});
