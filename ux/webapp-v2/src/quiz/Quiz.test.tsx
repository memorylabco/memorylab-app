import { completionReply, fakeAiEndpoint, finishingReply, streamReply, type AiReply } from '@memorylab/agent/test/fakeAiEndpoint';
import { initializeReviewData, type ContentDocument } from '@memorylab/core';
import { documentsToPush, getDocument, reviews, storePull, updateDocument, type Database } from '@memorylab/storage';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthProvider } from '../auth/AuthProvider';
import { contentApiUrl } from '../auth/config';
import { ToastProvider } from '../components/Toast';
import { routes } from '../routes';
import { StorageProvider } from '../storage/StorageProvider';
import { FakeFirebase } from '../test/fakeFirebase';
import { testAuthServices } from '../test/renderApp';
import { studyAiLoaded } from '../test/studyAiLoaded';
import { testStorage } from '../test/testStorage';
import { typedText } from '../update/typedText';

const STREAM = '/ai/completion/stream';
const COMPLETION = '/ai/completion';

let ai: ReturnType<typeof fakeAiEndpoint>;

// A finished quiz is saved through the agent, which loads LangChain; compiling it once here keeps that out of each test.
beforeAll(async () => {
  await Promise.all([import('../studyAi/StudyAiPanel'), import('../studyAi/session')]);
}, 60_000);

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function signedInId(firebase: FakeFirebase): string {
  let id = '';
  firebase.onUserChanged((user) => (id = user?.id ?? ''))();
  return id;
}

const REVIEW = { ...initializeReviewData(), repetitions: 3, nextReviewDate: '2026-12-01T09:00:00.000Z' };

// Synced copies, so the only documents waiting to be pushed are those the quiz writes.
function synced(userId: string, id: string, fields: Record<string, unknown> & { contentType: string }): ContentDocument {
  return { id, userId, createdAt: 1, updatedAt: 1, _deleted: false, serverEtag: '"1"', ...fields } as ContentDocument;
}

function note(
  userId: string,
  id: string,
  title: string,
  content: string,
  deck: string | null,
  extra: Record<string, unknown> = {},
) {
  return synced(userId, id, {
    contentType: 'note',
    title,
    content,
    topicId: deck,
    tags: [],
    isArchived: false,
    reviewData: REVIEW,
    ...extra,
  });
}

/** Cell Biology holds Mitochondria and Krebs cycle; Energy holds the electron transport chain. */
function cellBiology(db: Database, userId: string, extra: Record<string, Record<string, unknown>> = {}) {
  storePull(
    db,
    userId,
    [
      synced(userId, 'cells', { contentType: 'deck', title: 'Cell Biology' }),
      synced(userId, 'energy', { contentType: 'deck', title: 'Energy' }),
      note(userId, 'mito', 'Mitochondria', 'Cristae fold the inner membrane. See [[krebs|Krebs cycle]].', 'cells', extra.mito),
      note(userId, 'krebs', 'Krebs cycle', 'Runs in the matrix.', 'cells', extra.krebs),
      note(
        userId,
        'etc',
        'Electron transport chain',
        'Sits on the cristae. Protons build up in the intermembrane space.',
        'energy',
      ),
    ],
    { token: 'save-1' },
  );
}

function openApp(path: string, seed: (db: Database, userId: string) => void = cellBiology) {
  const firebase = new FakeFirebase({ signedInAs: 'ada@example.com', restoredBeforeSubscribing: true });
  const userId = signedInId(firebase);
  ai = fakeAiEndpoint(contentApiUrl, (token) => firebase.verifyIdToken(token)?.id === userId);
  vi.stubGlobal('fetch', ai.fetch);
  const { db, storage, refuseNext, refuseNextRead } = testStorage();
  seed(db, userId);
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <StrictMode>
      <StorageProvider storage={storage}>
        <ToastProvider>
          <AuthProvider services={testAuthServices(firebase)}>
            <RouterProvider router={router} />
          </AuthProvider>
        </ToastProvider>
      </StorageProvider>
    </StrictMode>,
  );
  return { db, storage, userId, router, refuseNext, refuseNextRead };
}

const option = (text: string, correct: boolean, noteId: string, why = '') => ({ text, correct, noteId, why });

const KREBS = {
  kind: 'fact',
  question: 'Where does the Krebs cycle run?',
  topic: 'where the Krebs cycle runs',
  sourceId: 'krebs',
  answer: 'In the matrix.',
  explanation: 'its enzymes sit in the matrix, inside the inner membrane.',
  options: [
    option('The matrix', true, 'krebs'),
    option('The cristae', false, 'etc', 'The cristae hold the electron transport chain.'),
    option('The intermembrane space', false, 'etc', 'That’s where protons build up.'),
    option('The nucleus', false, 'nowhere', 'The nucleus holds the cell’s DNA.'),
  ],
};

const CRISTAE = {
  kind: 'reason',
  question: 'Why does a muscle cell have more cristae than a skin cell?',
  topic: 'why cristae matter',
  sourceId: 'mito',
  answer: 'More inner membrane holds more of the machinery that makes ATP.',
  explanation: 'more inner membrane holds more electron transport chains.',
  options: [
    option('There’s more inner membrane for the machinery that makes ATP', true, 'mito'),
    option('There’s more room for the Krebs cycle', false, 'krebs', 'The Krebs cycle runs in the matrix.'),
    option('Protons build up there', false, 'etc', 'Protons build up in the intermembrane space.'),
  ],
};

const FOLDS = {
  kind: 'fact',
  question: 'What folds the inner membrane?',
  topic: 'what cristae are',
  sourceId: 'mito',
  answer: 'The cristae.',
  explanation: 'cristae are the folds of the inner membrane.',
  options: [
    option('Folds called cristae', true, 'mito'),
    option('The matrix enzymes', false, 'krebs', 'They sit in the matrix.'),
    option('Protons between the membranes', false, 'etc', 'They build up there.'),
  ],
};

const questions = (...asked: unknown[]) => completionReply(JSON.stringify({ questions: asked }));

const marked = (verdict: string, points: { kind: string; text: string }[]) =>
  completionReply(JSON.stringify({ verdict, points }));

/** A completion that arrives only once `release()` is called. */
function heldCompletion(text: string): { reply: AiReply; release: () => void } {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      await released;
      controller.enqueue(new TextEncoder().encode(JSON.stringify({ text })));
      controller.close();
    },
  });
  return { reply: { response: new Response(body, { headers: { 'Content-Type': 'application/json' } }), calls: [] }, release };
}

const sentWith = (preset: string) => ai.sent.filter((request) => request.body.preset === preset);

const quizRequest = (index = -1) => JSON.parse(sentWith('quiz-questions').at(index)!.body.messages[0]!.content!);

const quiz = () => screen.getByRole('dialog');

async function startDeckQuiz(user: ReturnType<typeof userEvent.setup>, ...asked: unknown[]) {
  ai.reply(COMPLETION, questions(...asked));
  await user.click(await screen.findByRole('button', { name: 'Quiz me' }));
  return screen.findByRole('dialog', { name: 'Cell Biology · from 2 notes' });
}

const choice = (name: string | RegExp) => within(quiz()).getByRole('radio', { name });

async function finish(user: ReturnType<typeof userEvent.setup>) {
  await user.click(within(quiz()).getByRole('button', { name: 'See results' }));
  return within(quiz()).findByRole('heading', { name: /right$/ });
}

function goOffline() {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  act(() => {
    window.dispatchEvent(new Event('offline'));
  });
}

it('a quiz stops when AI is turned off in another tab, and carries on once it is turned on there', async () => {
  const { storage, userId } = openApp('/decks/cells');
  const user = userEvent.setup();
  await startDeckQuiz(user, KREBS);
  await within(quiz()).findByText(KREBS.question);

  await act(() => storage.write('answerAi', userId, false));

  expect(await within(quiz()).findByText('AI is off, so the quiz has stopped.')).toBeInTheDocument();
  expect(choice(/matrix/i)).toBeDisabled();
  await user.click(within(quiz()).getByRole('button', { name: 'Turn on AI' }));
  await waitFor(() => expect(choice(/matrix/i)).toBeEnabled());
  expect(within(quiz()).getByText(KREBS.question)).toBeInTheDocument();
});

describe('starting a quiz', () => {
  it("quizzes a deck on its notes, with wrong options drawn from the user's notes", async () => {
    openApp('/decks/cells');
    const user = userEvent.setup();

    await startDeckQuiz(user, KREBS);

    const sent = quizRequest();
    expect(sent.material.map((item: { id: string }) => item.id).sort()).toEqual(['krebs', 'mito']);
    expect(sent.material).toContainEqual(
      expect.objectContaining({ id: 'krebs', title: 'Krebs cycle', content: 'Runs in the matrix.' }),
    );
    expect(sent.otherNotes).toContainEqual(expect.objectContaining({ id: 'etc', title: 'Electron transport chain' }));
    expect(await within(quiz()).findByText('Where does the Krebs cycle run?')).toBeInTheDocument();
    const choices = within(within(quiz()).getByRole('radiogroup', { name: 'Choices' })).getAllByRole('radio');
    expect(choices).toHaveLength(3);
    for (const name of ['The matrix', 'The cristae', 'The intermembrane space']) expect(choice(name)).toBeInTheDocument();
  });

  it('leaves out a question whose wrong options are not from the user’s notes', async () => {
    openApp('/decks/cells');
    const user = userEvent.setup();
    const invented = {
      ...KREBS,
      question: 'What does the Krebs cycle make?',
      options: [option('NADH', true, 'krebs'), option('Glucose', false, 'nowhere'), option('Starch', false, '')],
    };

    await startDeckQuiz(user, invented, KREBS);

    expect(await within(quiz()).findByText('Where does the Krebs cycle run?')).toBeInTheDocument();
    expect(within(quiz()).getByText('Question 1 of 1')).toBeInTheDocument();
    expect(within(quiz()).queryByText('What does the Krebs cycle make?')).not.toBeInTheDocument();
  });

  it('quizzes a note on itself and the notes it links to', async () => {
    openApp('/notes/mito');
    const user = userEvent.setup();
    ai.reply(COMPLETION, questions(CRISTAE));

    await user.click(await screen.findByRole('button', { name: 'Quiz me' }));

    expect(await screen.findByRole('dialog', { name: 'Mitochondria · from 2 notes' })).toBeInTheDocument();
    expect(
      quizRequest()
        .material.map((item: { id: string }) => item.id)
        .sort(),
    ).toEqual(['krebs', 'mito']);
  });

  it('is off while offline, and says so', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    openApp('/decks/cells');

    const button = await screen.findByRole('button', { name: 'Quiz me' });

    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription('Quiz me needs a connection.');
  });

  it('stops taking answers when the connection drops, and says so', async () => {
    openApp('/decks/cells');
    const user = userEvent.setup();
    await startDeckQuiz(user, KREBS);
    await within(quiz()).findByText('Where does the Krebs cycle run?');

    goOffline();

    expect(within(quiz()).getByRole('alert')).toHaveTextContent('The quiz needs a connection');
    expect(choice('The matrix')).toBeDisabled();
  });
});

describe('starting a quiz on nothing', () => {
  it('says there is nothing to quiz on', async () => {
    openApp('/decks/empty', (db, userId) => {
      cellBiology(db, userId);
      storePull(db, userId, [synced(userId, 'empty', { contentType: 'deck', title: 'Empty' })], { token: 'save-2' });
    });
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'Quiz me' }));

    expect(await screen.findByRole('dialog', { name: 'Nothing to quiz on' })).toBeInTheDocument();
    expect(sentWith('quiz-questions')).toHaveLength(0);
  });
});

describe('a quiz whose notes can’t be read', () => {
  it('says it couldn’t open, and opens on a second try', async () => {
    const { refuseNextRead } = openApp('/decks/cells');
    const user = userEvent.setup();
    refuseNextRead('quizMaterial');

    await user.click(await screen.findByRole('button', { name: 'Quiz me' }));
    expect(await screen.findByRole('dialog', { name: 'The quiz couldn’t open' })).toBeInTheDocument();
    ai.reply(COMPLETION, questions(KREBS));
    await user.click(within(quiz()).getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('dialog', { name: 'Cell Biology · from 2 notes' })).toBeInTheDocument();
  });

  it('tells the model, in chat, that the quiz couldn’t open', async () => {
    const { refuseNextRead } = openApp('/');
    const user = userEvent.setup();
    const panel = await openStudyAi(user);
    refuseNextRead('quizMaterial');
    ai.reply(COMPLETION, completionReply('Krebs quiz'));
    ai.reply(
      STREAM,
      startQuizCall({
        topic: 'Krebs cycle',
        notes: [{ id: 'krebs', title: 'Krebs cycle', content: 'Runs in the matrix.' }],
        total: 1,
      }),
    );
    ai.reply(STREAM, streamReply({ content: 'The quiz couldn’t open.' }));

    await ask(user, panel, 'Quiz me on the Krebs cycle');

    await within(panel).findByText('The quiz couldn’t open.');
    const toolAnswer = ai.sent
      .filter((request) => request.path === STREAM)
      .at(-1)!
      .body.messages.find((message) => message.role === 'tool');
    expect(toolAnswer?.content).toMatch(/^Tool error: The quiz couldn’t open/);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('answering', () => {
  it('calls a typed answer partly right, though choices were shown while it was marked', async () => {
    openApp('/decks/cells');
    const user = userEvent.setup();
    await startDeckQuiz(user, CRISTAE);
    const mark = heldCompletion(JSON.stringify({ verdict: 'partly', points: [{ kind: 'got', text: 'more ATP.' }] }));
    ai.reply(COMPLETION, mark.reply);

    await user.type(await within(quiz()).findByRole('textbox', { name: 'Your answer' }), 'More energy.');
    await user.click(within(quiz()).getByRole('button', { name: 'Check answer' }));
    await user.click(within(quiz()).getByRole('button', { name: 'Show choices' }));
    mark.release();

    expect(await within(quiz()).findByText('Partly right')).toBeInTheDocument();
    expect(within(quiz()).queryByText('Right, with choices')).not.toBeInTheDocument();
  });

  it('keeps an answer given while a typed one was still being marked', async () => {
    openApp('/decks/cells');
    const user = userEvent.setup();
    await startDeckQuiz(user, CRISTAE);
    const mark = heldCompletion(JSON.stringify({ verdict: 'missed', points: [{ kind: 'wrong', text: 'not so.' }] }));
    ai.reply(COMPLETION, mark.reply);

    await user.type(await within(quiz()).findByRole('textbox', { name: 'Your answer' }), 'Protons build up.');
    await user.click(within(quiz()).getByRole('button', { name: 'Check answer' }));
    await user.click(
      within(within(quiz()).getByRole('radiogroup', { name: 'Questions' })).getByRole('radio', { name: 'Quick check' }),
    );
    await user.click(choice('There’s more inner membrane for the machinery that makes ATP'));
    mark.release();
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));

    expect(within(quiz()).getByText('Right')).toBeInTheDocument();
    expect(within(quiz()).queryByText('Not quite')).not.toBeInTheDocument();
    expect(await finish(user)).toHaveTextContent('1 of 1 right');
  });

  it('asks a fact as multiple choice, and shows why a wrong pick is wrong', async () => {
    openApp('/decks/cells');
    const user = userEvent.setup();
    await startDeckQuiz(user, KREBS);

    await user.click(await within(quiz()).findByRole('radio', { name: 'The cristae' }));

    expect(within(quiz()).getByText('Not quite')).toBeInTheDocument();
    expect(choice(/The cristae/)).toHaveTextContent('The cristae hold the electron transport chain.');
    expect(within(quiz()).getByText(/Its enzymes sit in the matrix/)).toBeInTheDocument();
  });

  it('asks why in the user’s own words, has Study AI mark the answer, and takes “I was right”', async () => {
    openApp('/decks/cells');
    const user = userEvent.setup();
    await startDeckQuiz(user, CRISTAE);
    ai.reply(
      COMPLETION,
      marked('partly', [
        { kind: 'got', text: 'muscle cells need more ATP.' },
        { kind: 'missed', text: 'the membrane holds the electron transport chain.' },
      ]),
    );

    await user.type(await within(quiz()).findByRole('textbox', { name: 'Your answer' }), 'Muscles need more energy.');
    await user.click(within(quiz()).getByRole('button', { name: 'Check answer' }));

    expect(await within(quiz()).findByText('Partly right')).toBeInTheDocument();
    expect(within(quiz()).getByText('The membrane holds the electron transport chain.')).toBeInTheDocument();
    const sent = JSON.parse(sentWith('quiz-marking').at(-1)!.body.messages[0]!.content!);
    expect(sent).toMatchObject({ question: CRISTAE.question, answer: CRISTAE.answer, response: 'Muscles need more energy.' });
    expect(sent.note).toMatchObject({ title: 'Mitochondria' });

    await user.click(within(quiz()).getByRole('button', { name: 'I was right' }));
    expect(within(quiz()).getByText('Right')).toBeInTheDocument();
    expect(await finish(user)).toHaveTextContent('1 of 1 right');
  });

  it('counts a right pick after “Show choices” as partly right', async () => {
    openApp('/decks/cells');
    const user = userEvent.setup();
    await startDeckQuiz(user, CRISTAE);

    await user.click(await within(quiz()).findByRole('button', { name: 'Show choices' }));
    await user.click(choice('There’s more inner membrane for the machinery that makes ATP'));

    expect(within(quiz()).getByText('Right, with choices')).toBeInTheDocument();
    const result = await finish(user);
    expect(result).toHaveTextContent('0 of 1 right');
    expect(within(within(quiz()).getByRole('region', { name: 'Gaps' })).getByText(CRISTAE.question)).toBeInTheDocument();
  });

  it('asks in the format the Questions switch sets: Mixed, Quick check or Own words', async () => {
    openApp('/decks/cells');
    const user = userEvent.setup();
    await startDeckQuiz(user, CRISTAE, KREBS);
    const mode = (name: string) =>
      within(within(quiz()).getByRole('radiogroup', { name: 'Questions' })).getByRole('radio', { name });

    expect(await within(quiz()).findByRole('textbox', { name: 'Your answer' })).toBeInTheDocument();

    await user.click(mode('Quick check'));
    expect(within(quiz()).queryByRole('textbox', { name: 'Your answer' })).not.toBeInTheDocument();
    expect(choice('There’s more room for the Krebs cycle')).toBeInTheDocument();

    await user.click(choice('There’s more inner membrane for the machinery that makes ATP'));
    expect(within(quiz()).getByText('Right')).toBeInTheDocument();
    await user.click(within(quiz()).getByRole('button', { name: 'Next question' }));
    await user.click(mode('Own words'));
    expect(within(quiz()).getByRole('textbox', { name: 'Your answer' })).toBeInTheDocument();
    expect(within(quiz()).queryByRole('radiogroup', { name: 'Choices' })).not.toBeInTheDocument();

    await user.click(mode('Mixed'));
    expect(choice('The matrix')).toBeInTheDocument();
  });
});

it('counts an answer typed in a quiz as text to lose, though its question now shows choices', async () => {
  openApp('/decks/cells');
  const user = userEvent.setup();
  await startDeckQuiz(user, CRISTAE, KREBS);
  await user.type(await within(quiz()).findByRole('textbox', { name: 'Your answer' }), 'More energy.');

  await user.click(within(within(quiz()).getByRole('radiogroup', { name: 'Questions' })).getByRole('radio', { name: 'Quick check' }));

  expect(within(quiz()).queryByRole('textbox', { name: 'Your answer' })).not.toBeInTheDocument();
  expect(typedText()).toBe('lost');
});

const ATP = {
  ...KREBS,
  question: 'What carries energy round the cell?',
  topic: 'what carries energy',
  options: [option('ATP', true, 'mito'), option('Starch', false, 'etc'), option('DNA', false, 'krebs')],
};

const button = (name: string) => within(quiz()).getByRole('button', { name });
const questionNumber = (text: string) => within(quiz()).findByText(text);

describe('the keyboard', () => {
  it('answers by number, and goes on with Enter to the next question and then the results', async () => {
    openApp('/decks/cells');
    const user = userEvent.setup();
    await startDeckQuiz(user, KREBS, ATP);
    await questionNumber('Question 1 of 2');

    await user.keyboard('1{Enter}');
    expect(await questionNumber('Question 2 of 2')).toBeInTheDocument();
    await user.keyboard('1{Enter}');

    expect(await within(quiz()).findByRole('heading', { name: /of 2 right$/ })).toBeInTheDocument();
  });

  it('chooses nothing with Enter alone, while the questions are written, on a new question or on the results', async () => {
    openApp('/decks/cells');
    const user = userEvent.setup();
    const writing = heldCompletion(JSON.stringify({ questions: [KREBS] }));
    ai.reply(COMPLETION, writing.reply);
    await user.click(await screen.findByRole('button', { name: 'Quiz me' }));
    await within(await screen.findByRole('dialog')).findByText(/^Writing questions/);
    await waitFor(() => expect(quiz()).toContainElement(document.activeElement as HTMLElement));

    await user.keyboard('{Enter}');
    writing.release();
    await questionNumber('Question 1 of 1');
    await user.keyboard('{Enter}');
    expect(within(quiz()).queryByRole('button', { name: 'See results' })).not.toBeInTheDocument();

    await user.keyboard('1{Enter}{Enter}');
    expect(await within(quiz()).findByRole('heading', { name: /of 1 right$/ })).toBeInTheDocument();
  });

  it('is in the answer field when a question asks for your own words, and on Next question once the answer is marked', async () => {
    openApp('/decks/cells');
    const user = userEvent.setup();
    await startDeckQuiz(user, CRISTAE, KREBS);
    ai.reply(COMPLETION, marked('missed', [{ kind: 'missed', text: 'the membrane holds the machinery.' }]));
    await questionNumber('Question 1 of 2');

    await user.keyboard('More energy.{Meta>}{Enter}{/Meta}');
    expect(await within(quiz()).findByText('Not quite')).toBeInTheDocument();
    expect(button('Next question')).toHaveFocus();
    await user.click(button('I was right'));
    expect(button('Next question')).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(await questionNumber('Question 2 of 2')).toBeInTheDocument();
    await user.keyboard('1');
    expect(button('See results')).toHaveFocus();
  });

  it('stays in the answer field, with what was typed, when Study AI couldn’t mark it', async () => {
    openApp('/decks/cells');
    const user = userEvent.setup();
    await startDeckQuiz(user, CRISTAE);
    ai.reply(COMPLETION, { response: new Response('Overloaded', { status: 500 }), calls: [] });
    const field = await within(quiz()).findByRole('textbox', { name: 'Your answer' });

    await user.type(field, 'More energy.');
    await user.click(button('Check answer'));
    await within(quiz()).findByText(/couldn’t check your answer/);
    await user.keyboard(' For muscles.');

    expect(field).toHaveValue('More energy. For muscles.');
  });

  it('sends an answer once for a held key, though Study AI couldn’t mark it', async () => {
    openApp('/decks/cells');
    const user = userEvent.setup();
    await startDeckQuiz(user, CRISTAE);
    ai.reply(COMPLETION, { response: new Response('Overloaded', { status: 500 }), calls: [] });
    const field = await within(quiz()).findByRole('textbox', { name: 'Your answer' });
    await user.type(field, 'More energy.');

    fireEvent.keyDown(field, { key: 'Enter', ctrlKey: true });
    await within(quiz()).findByText(/couldn’t check your answer/);
    fireEvent.keyDown(field, { key: 'Enter', ctrlKey: true, repeat: true });
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));

    expect(sentWith('quiz-marking')).toHaveLength(1);
  });

  it('tries again with Enter when the questions couldn’t be written', async () => {
    openApp('/decks/cells');
    const user = userEvent.setup();
    ai.reply(COMPLETION, { response: new Response('Overloaded', { status: 500 }), calls: [] });
    await user.click(await screen.findByRole('button', { name: 'Quiz me' }));
    await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Try again' });
    await waitFor(() => expect(quiz()).toContainElement(document.activeElement as HTMLElement));

    ai.reply(COMPLETION, questions(KREBS));
    await user.keyboard('{Enter}');

    expect(await within(quiz()).findByText('Where does the Krebs cycle run?')).toBeInTheDocument();
  });
});

it('counts a picked answer as something to lose until the quiz is saved', async () => {
  openApp('/decks/cells');
  const user = userEvent.setup();
  await startDeckQuiz(user, KREBS);
  await questionNumber('Question 1 of 1');
  expect(typedText()).toBe('kept');

  await user.keyboard('1');
  expect(typedText()).toBe('lost');

  await user.keyboard('{Enter}');
  await within(quiz()).findByRole('heading', { name: /of 1 right$/ });
  await waitFor(() => expect(typedText()).toBe('kept'));
});

describe('the quiz’s wording', () => {
  it('names the formats the Questions switch chose over the first question', async () => {
    openApp('/decks/cells');
    const user = userEvent.setup();
    await startDeckQuiz(user, KREBS);
    await questionNumber('Question 1 of 1');
    const mode = (name: string) => within(within(quiz()).getByRole('radiogroup', { name: 'Questions' })).getByRole('radio', { name });
    const line = () => within(quiz()).getByText('Question 1 of 1').nextElementSibling;
    expect(line()).toHaveTextContent('Mixed formats');

    await user.click(mode('Quick check'));
    expect(line()).toHaveTextContent('Multiple choice');

    await user.click(mode('Own words'));
    expect(line()).toHaveTextContent('Your own words');
  });

  it('says each label once, and starts what the model wrote with a capital', async () => {
    openApp('/decks/cells');
    const user = userEvent.setup();
    const wrong = [
      option('The cristae', false, 'etc', 'wrong: this describes the electron transport chain.'),
      option('The intermembrane space', false, 'etc', 'mRNA is not made there.'),
    ];
    await startDeckQuiz(user, { ...KREBS, explanation: 'right: the enzymes sit in the matrix.', options: [KREBS.options[0], ...wrong] }, CRISTAE);
    await user.click(await within(quiz()).findByRole('radio', { name: 'The cristae' }));

    expect(within(quiz()).getByText('This describes the electron transport chain.')).toBeInTheDocument();
    expect(within(quiz()).getByText('The answer:').parentElement).toHaveTextContent(/^The answer: The enzymes sit in the matrix\.$/);

    ai.reply(COMPLETION, marked('partly', [{ kind: 'got', text: 'Got it: muscle cells need more ATP.' }, { kind: 'missed', text: 'pH falls too.' }]));
    await user.click(button('Next question'));
    await user.keyboard('More energy.{Meta>}{Enter}{/Meta}');

    expect((await within(quiz()).findByText('Got it:')).parentElement).toHaveTextContent(/^Got it: Muscle cells need more ATP\.$/);
    expect(within(quiz()).getByText('Missed:').parentElement).toHaveTextContent(/^Missed: pH falls too\.$/);
  });

  it.each([
    ['MacIntel', '⌘ ↵ to check'],
    ['Win32', 'Ctrl ↵ to check'],
  ])('names the key that checks a typed answer on %s', async (platform, hint) => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform);
    openApp('/decks/cells');
    const user = userEvent.setup();
    await startDeckQuiz(user, CRISTAE);

    expect(await within(quiz()).findByText(hint)).toBeInTheDocument();
  });
});

describe('leaving a quiz', () => {
  it('doesn’t start a new note behind it with N', async () => {
    const { router } = openApp('/decks/cells');
    const user = userEvent.setup();
    await startDeckQuiz(user, KREBS);
    await questionNumber('Question 1 of 1');

    await user.keyboard('n1n{Enter}n');
    expect(await within(quiz()).findByRole('heading', { name: /of 1 right$/ })).toBeInTheDocument();

    expect(router.state.location.pathname).toBe('/decks/cells');
  });

  const leavings = [
    ['End quiz', (user: ReturnType<typeof userEvent.setup>) => user.click(button('End quiz'))],
    ['Escape', (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Escape}')],
  ] as const;
  const asked = async () => {
    const question = await screen.findByRole('alertdialog', { name: 'End this quiz?' });
    await waitFor(() => expect(within(question).getByRole('button', { name: 'Keep going' })).toHaveFocus());
    return question;
  };

  it.each(leavings)('asks first with %s once a question is answered, and Enter then keeps the quiz going', async (_, leave) => {
    openApp('/decks/cells');
    const user = userEvent.setup();
    await startDeckQuiz(user, KREBS, ATP);
    await questionNumber('Question 1 of 2');
    await user.keyboard('1');

    await leave(user);
    expect(await asked()).toHaveTextContent('Your answer won’t be saved.');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());

    expect(await questionNumber('Question 1 of 2')).toBeInTheDocument();
    await waitFor(() => expect(button('Next question')).toHaveFocus());
    await user.keyboard('{Enter}');
    expect(await questionNumber('Question 2 of 2')).toBeInTheDocument();
  });

  it('ends, saving nothing, once you say so', async () => {
    const { db, userId } = openApp('/decks/cells');
    const user = userEvent.setup();
    await startDeckQuiz(user, KREBS, ATP);
    await questionNumber('Question 1 of 2');
    await user.keyboard('1{Enter}1{Escape}');

    expect(await asked()).toHaveTextContent('Your 2 answers won’t be saved.');
    await user.click(within(await asked()).getByRole('button', { name: 'End quiz' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(documentsToPush(db, userId)).toEqual([]);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Quiz me' })).toHaveFocus());
  });

  it('asks first when an answer is typed but not checked yet', async () => {
    openApp('/decks/cells');
    const user = userEvent.setup();
    await startDeckQuiz(user, CRISTAE);
    await user.type(await within(quiz()).findByRole('textbox', { name: 'Your answer' }), 'More energy.');

    await user.keyboard('{Escape}');
    await asked();
    await user.keyboard('{Enter}');

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    const field = within(quiz()).getByRole('textbox', { name: 'Your answer' });
    expect(field).toHaveValue('More energy.');
    await waitFor(() => expect(field).toHaveFocus());
  });

  it('asks first from results that couldn’t be saved', async () => {
    const { refuseNext } = openApp('/decks/cells');
    const user = userEvent.setup();
    await startDeckQuiz(user, KREBS);
    await questionNumber('Question 1 of 1');
    refuseNext('createDocument');
    await user.keyboard('1{Enter}');
    await within(quiz()).findByText('The quiz couldn’t be saved to Study AI.');

    await user.click(button('Done'));

    expect(await asked()).toHaveTextContent('Your answer won’t be saved.');
  });

  it.each(leavings)('closes at once with %s before any answer', async (_, leave) => {
    openApp('/decks/cells');
    const user = userEvent.setup();
    await startDeckQuiz(user, KREBS);
    await questionNumber('Question 1 of 1');

    await leave(user);

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('closes at once from the results', async () => {
    openApp('/decks/cells');
    const user = userEvent.setup();
    await startDeckQuiz(user, KREBS);
    await questionNumber('Question 1 of 1');
    await user.keyboard('1{Enter}');
    await within(quiz()).findByRole('heading', { name: /of 1 right$/ });

    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });
});

const cardButton = () => within(quiz()).queryByRole('button', { name: /card/i });

describe('a gap', () => {
  it('offers no flashcard, during the quiz or after it', async () => {
    openApp('/decks/cells');
    const user = userEvent.setup();
    await startDeckQuiz(user, KREBS, CRISTAE);

    await user.click(await within(quiz()).findByRole('radio', { name: 'The cristae' }));
    expect(cardButton()).not.toBeInTheDocument();
    await user.click(within(quiz()).getByRole('button', { name: 'Next question' }));
    await user.click(within(quiz()).getByRole('button', { name: 'I don’t know' }));
    expect(cardButton()).not.toBeInTheDocument();
    await finish(user);

    expect(cardButton()).not.toBeInTheDocument();
    expect(within(quiz()).queryByText(/flashcard/i)).not.toBeInTheDocument();
    expect(within(quiz()).getByRole('button', { name: 'Ask why in Study AI' })).toBeEnabled();
  });

  it('is listed by its question when the quiz ends', async () => {
    openApp('/decks/cells');
    const user = userEvent.setup();
    await startDeckQuiz(user, KREBS, CRISTAE);

    await user.click(await within(quiz()).findByRole('radio', { name: 'The matrix' }));
    await user.click(within(quiz()).getByRole('button', { name: 'Next question' }));
    await user.click(within(quiz()).getByRole('button', { name: 'I don’t know' }));
    await finish(user);

    const gaps = within(quiz()).getByRole('region', { name: 'Gaps' });
    expect(within(gaps).getByText(CRISTAE.question)).toBeInTheDocument();
    expect(within(gaps).queryByText(KREBS.question)).not.toBeInTheDocument();
  });

  it('offers no flashcard when the API still writes one with each question', async () => {
    const { db, userId } = openApp('/decks/cells');
    const user = userEvent.setup();
    await startDeckQuiz(user, { ...KREBS, card: { front: 'Where does the Krebs cycle run?', back: 'In the matrix.' } });

    await user.click(await within(quiz()).findByRole('button', { name: 'I don’t know' }));
    expect(cardButton()).not.toBeInTheDocument();
    expect(await finish(user)).toHaveTextContent('0 of 1 right');

    expect(cardButton()).not.toBeInTheDocument();
    await waitFor(() => expect(documentsToPush(db, userId).map((doc) => doc.contentType)).toEqual(['thread']));
  });
});

describe('a whole quiz', () => {
  it('writes nothing to any note, changes no revision dates, and writes no review', async () => {
    const { db, userId } = openApp('/decks/cells');
    const before = ['mito', 'krebs', 'etc'].map((id) => getDocument(db, userId, id));
    const user = userEvent.setup();
    await startDeckQuiz(user, KREBS, CRISTAE);

    await user.click(await within(quiz()).findByRole('radio', { name: 'The cristae' }));
    await user.click(within(quiz()).getByRole('button', { name: 'Next question' }));
    await user.click(within(quiz()).getByRole('button', { name: 'I don’t know' }));
    await finish(user);
    await waitFor(() => expect(documentsToPush(db, userId).map((doc) => doc.contentType)).toEqual(['thread']));

    expect(['mito', 'krebs', 'etc'].map((id) => getDocument(db, userId, id))).toEqual(before);
    expect(reviews(db, userId)).toEqual([]);
  });

  it('is saved only as a Study AI thread, which “Ask why in Study AI” opens', async () => {
    const { db, userId } = openApp('/decks/cells');
    const user = userEvent.setup();
    await startDeckQuiz(user, KREBS, CRISTAE);

    await user.click(await within(quiz()).findByRole('radio', { name: 'The matrix' }));
    await user.click(within(quiz()).getByRole('button', { name: 'Next question' }));
    await user.click(within(quiz()).getByRole('button', { name: 'I don’t know' }));
    expect(await finish(user)).toHaveTextContent('1 of 2 right');

    await waitFor(() => expect(documentsToPush(db, userId).map((doc) => doc.contentType)).toEqual(['thread']));
    await user.click(within(quiz()).getByRole('button', { name: 'Ask why in Study AI' }));

    await studyAiLoaded();
    const panel = screen.getByRole('complementary', { name: 'Study AI' });
    expect(await within(panel).findByRole('button', { name: /Cell Biology quiz/ })).toBeInTheDocument();
    const log = await within(panel).findByRole('log', { name: 'Conversation' });
    expect(await within(log).findByText('1 of 2 right')).toBeInTheDocument();
    expect(within(log).getByText('Quiz me on Cell Biology')).toBeInTheDocument();
    expect(within(log).getByText('Just now')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(within(panel).getByRole('textbox', { name: 'Ask Study AI' })).toHaveFocus());

    ai.reply(STREAM, streamReply({ content: 'Its enzymes sit there.' }));
    await user.type(within(panel).getByRole('textbox', { name: 'Ask Study AI' }), 'Why the matrix?');
    await user.click(within(panel).getByRole('button', { name: 'Send' }));
    await within(panel).findByText('Its enzymes sit there.');
    const told = ai.sent
      .filter((request) => request.path === STREAM)
      .at(-1)!
      .body.messages.map((message) => message.content ?? '')
      .join('\n');
    expect(told).toMatch(/Where does the Krebs cycle run\?.*right/);
    expect(told).toMatch(/Why does a muscle cell have more cristae than a skin cell\?.*skipped/);
  });

  it('remembers nothing from one quiz to the next', async () => {
    const { db, userId } = openApp('/decks/cells');
    const user = userEvent.setup();
    await startDeckQuiz(user, KREBS);
    await user.click(await within(quiz()).findByRole('radio', { name: 'The cristae' }));
    await finish(user);
    await waitFor(() => expect(documentsToPush(db, userId)).toHaveLength(1));

    ai.reply(COMPLETION, questions(KREBS));
    await user.click(within(quiz()).getByRole('button', { name: 'Play again' }));

    await within(quiz()).findByText('Question 1 of 1');
    expect(quizRequest(-1)).toEqual(quizRequest(0));
    expect(within(quiz()).getByText('Where does the Krebs cycle run?')).toBeInTheDocument();
    expect(within(quiz()).getByRole('radio', { name: 'The matrix' })).toBeEnabled();
  });
});

describe('an answer after a quiz', () => {
  type User = ReturnType<typeof userEvent.setup>;

  const study = () => within(screen.getByRole('complementary', { name: 'Study AI' }));

  /** Answers the quiz on screen wrong, or right where `right` says so, and asks Study AI about it. */
  async function askAfter(user: User, asked: (typeof KREBS)[], right: (typeof KREBS)[] = []) {
    for (const [i, question] of asked.entries()) {
      await within(quiz()).findByText(question.question);
      if (question.kind === 'reason') await user.click(within(quiz()).getByRole('button', { name: 'Show choices' }));
      await user.click(choice(question.options[right.includes(question) ? 0 : 1]!.text));
      if (i < asked.length - 1) await user.click(within(quiz()).getByRole('button', { name: 'Next question' }));
    }
    await finish(user);
    await user.click(within(quiz()).getByRole('button', { name: 'Ask why in Study AI' }));
    await studyAiLoaded();
    await study().findByText(/right$/);
    ai.reply(STREAM, streamReply({ content: 'Its enzymes sit there.' }));
    await user.type(study().getByRole('textbox', { name: 'Ask Study AI' }), 'Why the matrix?');
    await user.click(study().getByRole('button', { name: 'Send' }));
    return within(await study().findByRole('group', { name: 'Answer' }));
  }

  it('asks you the one question you missed again, and keeps the result in the same thread', async () => {
    const { db, userId } = openApp('/decks/cells');
    const user = userEvent.setup();
    await startDeckQuiz(user, KREBS, FOLDS);
    const answer = await askAfter(user, [KREBS, FOLDS], [FOLDS]);

    await user.click(await answer.findByRole('button', { name: 'Ask me again' }));

    await screen.findByRole('dialog', { name: 'Cell Biology · one question' });
    expect(within(quiz()).getByText('Question 1 of 1')).toBeInTheDocument();
    expect(within(quiz()).getByText(KREBS.question)).toBeInTheDocument();
    await user.click(choice('The matrix'));
    await finish(user);
    expect(sentWith('quiz-questions')).toHaveLength(1);
    await user.click(within(quiz()).getByRole('button', { name: 'Done' }));

    expect(await study().findByText('1 of 1 right')).toBeInTheDocument();
    expect(study().getByText('1 of 2 right')).toBeInTheDocument();
    expect(documentsToPush(db, userId).map((doc) => doc.contentType)).toEqual(['thread']);
  });

  it('lets you pick which question to be asked again when you missed several, marked against its note as it is now', async () => {
    const { db, userId } = openApp('/decks/cells');
    const user = userEvent.setup();
    await startDeckQuiz(user, KREBS, FOLDS, CRISTAE);
    const answer = await askAfter(user, [KREBS, FOLDS, CRISTAE], [FOLDS]);
    act(() => void updateDocument(db, userId, 'mito', { content: 'Cristae hold the ATP synthase.' }));

    await user.click(await answer.findByRole('button', { name: 'Ask me again' }));
    const offered = await screen.findAllByRole('menuitem');
    expect(offered.map((item) => item.textContent)).toEqual([KREBS.question, CRISTAE.question]);
    await user.click(offered[1]!);

    await screen.findByRole('dialog', { name: 'Cell Biology · one question' });
    ai.reply(COMPLETION, marked('right', []));
    await user.type(within(quiz()).getByRole('textbox', { name: 'Your answer' }), 'More membrane');
    await user.click(within(quiz()).getByRole('button', { name: 'Check answer' }));
    await within(quiz()).findByText('Right');
    expect(JSON.parse(sentWith('quiz-marking').at(-1)!.body.messages[0]!.content!)).toMatchObject({
      question: CRISTAE.question,
      note: { title: 'Mitochondria', content: 'Cristae hold the ATP synthase.' },
    });
  });

  it('asks the same question again on Play again, in the same thread', async () => {
    const { db, userId } = openApp('/decks/cells');
    const user = userEvent.setup();
    await startDeckQuiz(user, KREBS);
    const answer = await askAfter(user, [KREBS]);
    await user.click(await answer.findByRole('button', { name: 'Ask me again' }));
    await screen.findByRole('dialog', { name: 'Cell Biology · one question' });
    await user.click(choice('The cristae'));
    await finish(user);

    await user.click(within(quiz()).getByRole('button', { name: 'Play again' }));

    expect(await within(quiz()).findByText('Question 1 of 1')).toBeInTheDocument();
    await user.click(choice('The matrix'));
    await finish(user);
    await user.click(within(quiz()).getByRole('button', { name: 'Done' }));
    expect(await study().findByText('1 of 1 right')).toBeInTheDocument();
    expect(sentWith('quiz-questions')).toHaveLength(1);
    expect(documentsToPush(db, userId)).toHaveLength(1);
  });

  it('offers nothing to ask again when you missed nothing', async () => {
    openApp('/decks/cells');
    const user = userEvent.setup();
    await startDeckQuiz(user, KREBS);

    const answer = await askAfter(user, [KREBS], [KREBS]);

    await answer.findByRole('button', { name: 'Copy answer' });
    expect(answer.queryByRole('button', { name: 'Ask me again' })).not.toBeInTheDocument();
  });

  it('can’t ask again while offline', async () => {
    openApp('/decks/cells');
    const user = userEvent.setup();
    await startDeckQuiz(user, KREBS);
    const answer = await askAfter(user, [KREBS]);
    await answer.findByRole('button', { name: 'Ask me again' });

    goOffline();

    expect(answer.getByRole('button', { name: 'Ask me again' })).toBeDisabled();
  });

  it('can’t pick a question either once the connection drops with the menu open', async () => {
    openApp('/decks/cells');
    const user = userEvent.setup();
    await startDeckQuiz(user, KREBS, FOLDS);
    const answer = await askAfter(user, [KREBS, FOLDS]);
    await user.click(await answer.findByRole('button', { name: 'Ask me again' }));
    await screen.findAllByRole('menuitem');

    goOffline();
    await user.keyboard('{ArrowDown}{Enter}');
    for (const item of screen.queryAllByRole('menuitem')) await user.click(item);

    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(screen.queryByRole('dialog', { name: 'Cell Biology · one question' })).not.toBeInTheDocument();
  });

  it('says so when the question’s note couldn’t be read, and asks it on a second try', async () => {
    const { refuseNextRead } = openApp('/decks/cells');
    const user = userEvent.setup();
    await startDeckQuiz(user, KREBS);
    const answer = await askAfter(user, [KREBS]);
    refuseNextRead('quizMaterial');

    await user.click(await answer.findByRole('button', { name: 'Ask me again' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'The quiz couldn’t open' })).getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('dialog', { name: 'Cell Biology · one question' })).toBeInTheDocument();
  });
});

describe('a quiz is never offered unasked', () => {
  it('by a chat reply', async () => {
    openApp('/decks/cells');
    const user = userEvent.setup();
    const panel = await openStudyAi(user);
    ai.reply(COMPLETION, completionReply('Cristae'));
    ai.reply(STREAM, streamReply({ content: 'Cristae fold the inner membrane. Want me to quiz you on it?' }));

    await ask(user, panel, 'What are cristae?');

    await within(panel).findByText(/Cristae fold the inner membrane/);
    expect(within(panel).queryByRole('button', { name: /quiz/i })).not.toBeInTheDocument();
    expect(within(panel).queryByRole('link', { name: /quiz/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(sentWith('quiz-questions')).toHaveLength(0);
  });
});

async function openStudyAi(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Open Study AI' }));
  await studyAiLoaded();
  const box = screen.getByRole('textbox', { name: 'Ask Study AI' });
  // The agent loads when the panel first opens.
  await waitFor(() => expect(box).toBeEnabled(), { timeout: 15_000 });
  return screen.getByRole('complementary', { name: 'Study AI' });
}

async function ask(user: ReturnType<typeof userEvent.setup>, panel: HTMLElement, message: string) {
  await user.type(within(panel).getByRole('textbox', { name: 'Ask Study AI' }), message);
  await user.click(within(panel).getByRole('button', { name: 'Send' }));
}

const startQuizCall = (args: Record<string, unknown>) =>
  streamReply({ toolCalls: [{ id: 'call_1', name: 'start_quiz', arguments: JSON.stringify(args) }] });

describe('a quiz asked for in chat', () => {
  it('opens on the notes the model chose, and is saved in that thread', async () => {
    const { db, userId } = openApp('/');
    const user = userEvent.setup();
    const panel = await openStudyAi(user);
    ai.reply(COMPLETION, completionReply('Krebs quiz'));
    ai.reply(
      STREAM,
      startQuizCall({
        topic: 'Krebs cycle',
        notes: [{ id: 'krebs', title: 'Krebs cycle', content: 'Runs in the matrix.' }],
        total: 1,
      }),
    );
    ai.reply(COMPLETION, questions(KREBS));
    ai.reply(STREAM, streamReply({ content: 'Your quiz is open.' }));

    await ask(user, panel, 'Quiz me on the Krebs cycle');

    expect(await screen.findByRole('dialog', { name: 'Krebs cycle · from 1 note' })).toBeInTheDocument();
    expect(quizRequest().material.map((item: { id: string }) => item.id)).toEqual(['krebs']);
    await within(panel).findByText('Your quiz is open.');
    const toolAnswer = ai.sent
      .filter((request) => request.path === STREAM)
      .at(-1)!
      .body.messages.find((message) => message.role === 'tool');
    expect(toolAnswer?.content).toMatch(/open/);

    await user.click(await within(quiz()).findByRole('radio', { name: 'The matrix' }));
    expect(await finish(user)).toHaveTextContent('1 of 1 right');
    await user.click(within(quiz()).getByRole('button', { name: 'Done' }));

    expect(await within(panel).findByText('1 of 1 right')).toBeInTheDocument();
    expect(documentsToPush(db, userId).filter((doc) => doc.contentType === 'thread')).toHaveLength(1);
  });

  it('keeps the result when the quiz ends before the chat’s reply does', async () => {
    openApp('/');
    const user = userEvent.setup();
    const panel = await openStudyAi(user);
    ai.reply(COMPLETION, completionReply('Krebs quiz'));
    ai.reply(
      STREAM,
      startQuizCall({
        topic: 'Krebs cycle',
        notes: [{ id: 'krebs', title: 'Krebs cycle', content: 'Runs in the matrix.' }],
        total: 1,
      }),
    );
    ai.reply(COMPLETION, questions(KREBS));
    const chat = finishingReply('Your quiz is open.');
    ai.reply(STREAM, chat.reply);

    await ask(user, panel, 'Quiz me on the Krebs cycle');
    await user.click(await within(await screen.findByRole('dialog')).findByRole('radio', { name: 'The matrix' }));
    await finish(user);
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    chat.finish();
    await user.click(within(quiz()).getByRole('button', { name: 'Done' }));

    expect(await within(panel).findByText('1 of 1 right')).toBeInTheDocument();
    expect(within(panel).getByText('Your quiz is open.')).toBeInTheDocument();
  });

  it('keeps a retried quiz in the thread that asked for it', async () => {
    const { db, userId } = openApp('/');
    const user = userEvent.setup();
    const panel = await openStudyAi(user);
    ai.reply(COMPLETION, completionReply('Krebs quiz'));
    ai.reply(
      STREAM,
      startQuizCall({
        topic: 'Krebs cycle',
        notes: [{ id: 'krebs', title: 'Krebs cycle', content: 'Runs in the matrix.' }],
        total: 1,
      }),
    );
    ai.reply(COMPLETION, { response: new Response('Overloaded', { status: 500 }), calls: [] });
    ai.reply(STREAM, streamReply({ content: 'Your quiz is open.' }));

    await ask(user, panel, 'Quiz me on the Krebs cycle');
    await within(panel).findByText('Your quiz is open.');
    ai.reply(COMPLETION, questions(KREBS));
    await user.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Try again' }));
    await user.click(await within(quiz()).findByRole('radio', { name: 'The matrix' }));
    await finish(user);
    await user.click(within(quiz()).getByRole('button', { name: 'Done' }));

    expect(await within(panel).findByText('1 of 1 right')).toBeInTheDocument();
    expect(documentsToPush(db, userId).filter((doc) => doc.contentType === 'thread')).toHaveLength(1);
  });

  it('quizzes on no other note when a note the model names by id is gone', async () => {
    openApp('/');
    const user = userEvent.setup();
    const panel = await openStudyAi(user);
    ai.reply(COMPLETION, completionReply('Krebs quiz'));
    ai.reply(
      STREAM,
      startQuizCall({
        topic: 'Krebs cycle',
        notes: [{ id: 'deleted', title: 'Krebs cycle', content: 'Runs in the matrix.' }],
        total: 1,
      }),
    );
    ai.reply(STREAM, streamReply({ content: 'There are no notes on that.' }));

    await ask(user, panel, 'Quiz me on the Krebs cycle');

    await within(panel).findByText('There are no notes on that.');
    const toolAnswer = ai.sent
      .filter((request) => request.path === STREAM)
      .at(-1)!
      .body.messages.find((message) => message.role === 'tool');
    expect(toolAnswer?.content).toMatch(/no notes/);
    expect(sentWith('quiz-questions')).toHaveLength(0);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('asks as many questions as the model asked for, on the page on screen', async () => {
    openApp('/pages/week3', (db, userId) => {
      cellBiology(db, userId);
      storePull(
        db,
        userId,
        [
          synced(userId, 'week3', {
            contentType: 'page',
            title: 'Week 3 — Energy',
            content: {
              type: 'doc',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Uncoupling makes heat.' }] }],
            },
          }),
        ],
        { token: 'save-2' },
      );
    });
    const user = userEvent.setup();
    const panel = await openStudyAi(user);
    ai.reply(COMPLETION, completionReply('Week 3 quiz'));
    ai.reply(STREAM, startQuizCall({ topic: 'Week 3', total: 2 }));
    ai.reply(COMPLETION, questions({ ...KREBS, sourceId: 'week3' }));
    ai.reply(STREAM, streamReply({ content: 'Your quiz is open.' }));

    await ask(user, panel, 'Quiz me twice on this page');

    await screen.findByRole('dialog', { name: 'Week 3 — Energy · from the page' });
    expect(quizRequest().count).toBe(2);
  });

  it('quizzes the page on screen when the model names no notes', async () => {
    openApp('/pages/week3', (db, userId) => {
      cellBiology(db, userId);
      storePull(
        db,
        userId,
        [
          synced(userId, 'week3', {
            contentType: 'page',
            title: 'Week 3 — Energy',
            content: {
              type: 'doc',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Uncoupling makes heat.' }] }],
            },
          }),
        ],
        { token: 'save-2' },
      );
    });
    const user = userEvent.setup();
    const panel = await openStudyAi(user);
    ai.reply(COMPLETION, completionReply('Week 3 quiz'));
    ai.reply(STREAM, startQuizCall({ topic: 'Week 3', total: 2 }));
    ai.reply(COMPLETION, questions({ ...KREBS, sourceId: 'week3' }));
    ai.reply(STREAM, streamReply({ content: 'Your quiz is open.' }));

    await ask(user, panel, 'Quiz me on this page');

    expect(await screen.findByRole('dialog', { name: 'Week 3 — Energy · from the page' })).toBeInTheDocument();
    expect(quizRequest().material).toEqual([
      expect.objectContaining({ id: 'week3', content: expect.stringContaining('Uncoupling makes heat.') }),
    ]);
  });
});

describe('a quiz on a selection', () => {
  it('asks about the selected text, from the note it was selected in', async () => {
    openApp('/notes/mito');
    const user = userEvent.setup();
    const panel = await openStudyAi(user);
    const editor = await screen.findByRole('textbox', { name: 'Note' });
    const text = await within(editor).findByText(/Cristae fold the inner membrane/);
    const range = document.createRange();
    const node = [...text.childNodes].find((child) => child.nodeType === Node.TEXT_NODE)!;
    range.setStart(node, 0);
    range.setEnd(node, 'Cristae fold the inner membrane.'.length);
    act(() => {
      getSelection()!.removeAllRanges();
      getSelection()!.addRange(range);
      document.dispatchEvent(new Event('selectionchange'));
    });
    ai.reply(COMPLETION, questions(CRISTAE));

    await user.click(await within(panel).findByRole('button', { name: 'Quiz me on the selection' }));

    expect(await screen.findByRole('dialog', { name: 'Mitochondria · from your selection' })).toBeInTheDocument();
    expect(quizRequest().material).toEqual([
      expect.objectContaining({ id: 'mito', content: 'Cristae fold the inner membrane.' }),
    ]);
  });
});
