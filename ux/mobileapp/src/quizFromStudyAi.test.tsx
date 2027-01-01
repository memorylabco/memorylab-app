import { createDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';

import { openAppDatabase } from './storage/appDatabase';
import { studyAiThreads } from './studyAi/threads';
import { editorPage, typeInEditor } from './test/editorPage';
import { acceptIdToken, keyboard, network, setOffline, showKeyboard, user, type AgentReply } from './test/fakes';
import { act, configure, fireEvent, renderRouter, screen, waitFor, within } from './test/router';
import { signedIn } from './test/signedIn';

// Storage, the editor's page and the agent do their real work here, which a busy machine slows.
configure({ asyncUtilTimeout: 10_000 });
jest.setTimeout(30_000);

let db: Database;
let asked: any[];

const note = (id: string, title: string, text: string, topicId: string | null) =>
  createDocument(db, { id, userId: user.id, contentType: 'note', title, content: text, tags: [], topicId });

beforeEach(async () => {
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.delete(content).run();
  await signedIn();
  createDocument(db, { id: 'd-bio', userId: user.id, contentType: 'deck', title: 'Biology' });
  note('n-osmosis', 'Osmosis', 'Water crosses a membrane.', 'd-bio');
  note('n-diffusion', 'Diffusion', 'Particles spread out.', 'd-bio');
  note('n-salt', 'Salt', 'Draws water.', null);
  asked = [];
  network.model = (preset, prompt) => {
    if (preset !== 'quiz-questions') return '';
    const request = JSON.parse(prompt);
    asked.push(request);
    const [{ id }] = request.material;
    const wrong = [...request.material.slice(1), ...request.otherNotes].slice(0, 2);
    return JSON.stringify({
      questions: [
        {
          kind: 'fact',
          question: 'What crosses the membrane?',
          topic: 'osmosis',
          sourceId: id,
          answer: 'Water.',
          explanation: 'Water crosses it.',
          options: [{ text: 'Water', correct: true, noteId: id }, ...wrong.map((other: { id: string; title: string }) => ({ text: other.title, correct: false, noteId: other.id }))],
        },
      ],
    });
  };
});

/** The model starts a quiz when asked for one, then says `then` once told whether it opened. */
function quizzes(args: object, then: AgentReply = {}) {
  const told: string[] = [];
  network.agent = ({ messages }) => {
    const last = messages.at(-1)!;
    if (last.role !== 'tool') return { toolCalls: [{ id: 'call-1', name: 'start_quiz', arguments: JSON.stringify({ topic: 'Biology', total: 3, ...args }) }] };
    told.push(last.content!);
    return { tokens: [last.content!.includes('is open') ? 'Your quiz is open.' : 'There’s nothing to quiz you on.'], ...then };
  };
  return told;
}

const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));

async function open(path: string) {
  await renderRouter('./src/app', { initialUrl: path });
  jest.useRealTimers();
}

async function ask(message: string) {
  await waitFor(() => expect(screen.getByLabelText('Message')).toBeVisible());
  await fireEvent.changeText(screen.getByLabelText('Message'), message);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled());
  await press('Send');
}

async function finish() {
  await screen.findByText('What crosses the membrane?');
  await fireEvent.press(screen.getByRole('radio', { name: 'Water' }));
  await press('See results');
  await press('Done');
}

const notesIn = (deck: { id: string; title: string }[]) => deck.map(({ id, title }) => ({ id, title, content: '' }));
const biology = notesIn([{ id: 'n-osmosis', title: 'Osmosis' }, { id: 'n-diffusion', title: 'Diffusion' }]);

test('“Quiz me on my Biology deck” opens a quiz on the notes found, and its result is saved and shown in that conversation', async () => {
  quizzes({ notes: biology });
  await open('/study-ai');

  await ask('Quiz me on my Biology deck');
  expect(await screen.findByRole('header', { name: 'Biology · from 2 notes' })).toBeVisible();
  await finish();

  await waitFor(() => expect(screen).toHavePathname('/study-ai'));
  expect(await screen.findByText('1 of 1 right')).toBeVisible();
  expect(within(screen.getByLabelText('Conversation')).getByText('Quiz me on my Biology deck')).toBeVisible();
  expect(screen.getByText('Your quiz is open.')).toBeVisible();
  expect(asked[0].material.map((item: { id: string }) => item.id).sort()).toEqual(['n-diffusion', 'n-osmosis']);
  expect(studyAiThreads(db, user.id)).toHaveLength(1);
});

test('a quiz started once Study AI’s question is answered opens, and its result is kept with the answer', async () => {
  quizzes({ notes: biology });
  const start = network.agent!;
  network.agent = (request) =>
    request.messages.at(-1)!.content === 'Quiz me'
      ? { toolCalls: [{ id: 'ask', name: 'ask_user', arguments: JSON.stringify({ question: 'On which deck?' }) }] }
      : start(request);
  await open('/study-ai');
  await ask('Quiz me');
  await fireEvent.changeText(await screen.findByLabelText('Your answer'), 'Biology');

  await press('Answer');
  await finish();

  await waitFor(() => expect(screen).toHavePathname('/study-ai'));
  expect(await screen.findByText('1 of 1 right')).toBeVisible();
  expect(screen.getByText('On which deck? Biology')).toBeVisible();
});

test('a result waits for the reply that opened its quiz, and both are kept', async () => {
  let release!: () => void;
  const until = new Promise<void>((resolve) => (release = resolve));
  quizzes({ notes: biology }, { until });
  await open('/study-ai');

  await ask('Quiz me on my Biology deck');
  await finish();
  await waitFor(() => expect(screen).toHavePathname('/study-ai'));
  expect(screen.queryByText('1 of 1 right')).toBeNull();
  await act(async () => release());

  expect(await screen.findByText('1 of 1 right')).toBeVisible();
  expect(screen.getByText('Your quiz is open.')).toBeVisible();
});

test('a message stays with the quiz it opened when the reply after fails, and keeps its result', async () => {
  quizzes({ notes: biology }, { until: Promise.reject(new Error('The connection dropped')) });
  await open('/study-ai');

  await ask('Quiz me on my Biology deck');
  await finish();

  await waitFor(() => expect(screen).toHavePathname('/study-ai'));
  expect(await screen.findByText('1 of 1 right')).toBeVisible();
  expect(within(screen.getByLabelText('Conversation')).getByText('Quiz me on my Biology deck')).toBeVisible();
  expect(screen.getByLabelText('Message')).toHaveDisplayValue('');
  expect(screen.queryByText('Study AI couldn’t answer. Try again.')).toBeNull();
});

const left = (title = 'Biology') => screen.findByLabelText(`Quiz on ${title}, not finished`);

/** Asks for a quiz on the Biology deck, and leaves it before an answer. */
async function leaveQuiz() {
  await ask('Quiz me on my Biology deck');
  await screen.findByText('What crosses the membrane?');
  await press('End quiz');
  await waitFor(() => expect(screen).toHavePathname('/study-ai'));
}

test('a quiz left before it is finished has a card in its conversation, which opens one on the same notes, until its result is there', async () => {
  quizzes({ notes: biology });
  await open('/study-ai');
  await leaveQuiz();

  const card = within(await left());
  expect(card.getByText('Biology')).toBeVisible();
  expect(screen.getByText('Your quiz is open.')).toBeVisible();
  await fireEvent.press(card.getByRole('button', { name: 'Open quiz' }));
  expect(await screen.findByRole('header', { name: 'Biology · from 2 notes' })).toBeVisible();
  await finish();

  await waitFor(() => expect(screen).toHavePathname('/study-ai'));
  expect(await screen.findByText('1 of 1 right')).toBeVisible();
  expect(screen.queryByLabelText('Quiz on Biology, not finished')).toBeNull();
  expect(asked).toHaveLength(2);
  expect(asked[1].material.map((item: { id: string }) => item.id).sort()).toEqual(['n-diffusion', 'n-osmosis']);
  expect(studyAiThreads(db, user.id)).toHaveLength(1);
});

test('a quiz left has its card when its conversation is opened again, off while offline with why', async () => {
  quizzes({ notes: biology });
  await open('/');
  await press('New note');
  await leaveQuiz();
  await left();
  await press('Close');
  await press('New note');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Study AI' })).toBeEnabled());
  await press('Study AI');
  await fireEvent.press(within(await screen.findByLabelText('Earlier conversations')).getByRole('button', { name: /, Today$/ }));

  const card = within(await left());
  expect(card.getByRole('button', { name: 'Open quiz' })).toBeEnabled();
  await act(async () => setOffline(true));

  expect(card.getByRole('button', { name: 'Open quiz' })).toBeDisabled();
  expect(card.getByText('The quiz needs a connection.')).toBeVisible();
});

test('a quiz left on a deck too big for one quiz opens on the same notes again', async () => {
  for (let i = 0; i < 25; i++) note(`n-${i}`, `Note ${i}`, `Fact ${i}.`, 'd-bio');
  quizzes({});
  await open('/deck/d-bio');
  await press('Study AI');
  await ask('Quiz me on this');
  await screen.findByText('What crosses the membrane?');
  await press('End quiz');

  await fireEvent.press(within(await left()).getByRole('button', { name: 'Open quiz' }));

  await waitFor(() => expect(asked).toHaveLength(2));
  const [first, second] = asked.map(({ material }) => material.map((item: { id: string }) => item.id).sort());
  expect(first).toHaveLength(12);
  expect(second).toEqual(first);
});

test('a quiz left has its card when the reply that opened it fails', async () => {
  quizzes({ notes: biology }, { until: Promise.reject(new Error('The connection dropped')) });
  await open('/study-ai');

  await leaveQuiz();

  expect(await left()).toBeVisible();
});

test('a quiz on the deck Study AI was opened from, left, opens on that deck again from elsewhere', async () => {
  quizzes({});
  await open('/deck/d-bio');
  await press('Study AI');
  await ask('Quiz me on this');
  await screen.findByText('What crosses the membrane?');
  await press('End quiz');
  await left();
  await press('Close');
  await press('Back to decks');
  await press('New note');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Study AI' })).toBeEnabled());
  await press('Study AI');
  await fireEvent.press(within(await screen.findByLabelText('Earlier conversations')).getByRole('button', { name: /, Today$/ }));

  await fireEvent.press(within(await left()).getByRole('button', { name: 'Open quiz' }));

  expect(await screen.findByRole('header', { name: 'Biology · from 2 notes' })).toBeVisible();
});

// The model names the open note as its instructions say to, or nothing.
test.each([
  ['named by the model', { notes: [{ id: 'n-osmosis', title: 'Osmosis', content: 'Water crosses a membrane towards salt.' }] }, 'Biology'],
  ['not named', {}, 'Osmosis'],
])('“Quiz me on this” quizzes the note Study AI was opened from, %s, with what isn’t saved in it', async (_, args, title) => {
  quizzes(args);
  await renderRouter('./src/app', { initialUrl: '/note/n-osmosis' });
  await editorPage();
  jest.useRealTimers();
  await typeInEditor('Water crosses a membrane towards salt.');
  await press('Study AI');

  await ask('Quiz me on this');

  expect(await screen.findByRole('header', { name: `${title} · from 1 note` })).toBeVisible();
  await waitFor(() => expect(asked).toHaveLength(1));
  expect(asked[0]).toMatchObject({ count: 3, material: [{ id: 'n-osmosis', content: 'Water crosses a membrane towards salt.' }] });
});

test('“Quiz me on this” quizzes the deck Study AI was opened from, and puts the keyboard away', async () => {
  quizzes({});
  await open('/deck/d-bio');
  await press('Study AI');
  await act(async () => showKeyboard('field'));

  await ask('Quiz me on this');

  expect(await screen.findByRole('header', { name: 'Biology · from 2 notes' })).toBeVisible();
  expect(keyboard.for).toBeNull();
});

test('with nothing to quiz on, no quiz opens and Study AI is told to say so', async () => {
  const told = quizzes({ notes: [] });
  await open('/study-ai');

  await ask('Quiz me');

  expect(await screen.findByText('There’s nothing to quiz you on.')).toBeVisible();
  expect(told).toEqual([expect.stringContaining('There are no notes to quiz the user on')]);
  expect(screen).toHavePathname('/study-ai');
  expect(asked).toEqual([]);
});

test('Try again after questions couldn’t be written keeps the result in the conversation that asked', async () => {
  quizzes({ notes: biology });
  const model = network.model;
  network.model = (preset, prompt) => (preset === 'quiz-questions' ? '{"questions":[]}' : model!(preset, prompt));
  await open('/study-ai');
  await ask('Quiz me on my Biology deck');
  await screen.findByText('Study AI couldn’t write a quiz from these notes. Try again in a moment.');

  network.model = model;
  await press('Try again');
  await finish();

  expect(await screen.findByText('1 of 1 right')).toBeVisible();
  expect(studyAiThreads(db, user.id)).toHaveLength(1);
});

test('Quiz again on a result asks about the same notes, saves in a conversation of its own, and is off while offline', async () => {
  quizzes({ notes: biology });
  await open('/study-ai');
  await ask('Quiz me on my Biology deck');
  await finish();
  await screen.findByText('1 of 1 right');

  await act(async () => setOffline(true));
  expect(screen.getByRole('button', { name: 'Quiz again' })).toBeDisabled();
  await act(async () => setOffline(false));
  await press('Quiz again');
  await finish();

  await waitFor(() => expect(studyAiThreads(db, user.id).map((thread) => thread.name)).toContain('Biology quiz'));
  expect(asked).toHaveLength(2);
  expect(asked[1].material.map((item: { id: string }) => item.id).sort()).toEqual(['n-diffusion', 'n-osmosis']);
  await waitFor(() => expect(screen).toHavePathname('/study-ai'));
  expect(within(screen.getByLabelText('Conversation')).getAllByText('1 of 1 right')).toHaveLength(1);
});
