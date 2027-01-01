import { createStudyAgent, databaseStorage } from '@memorylab/agent';
import { createDocument, getDocument, reviews, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { sql } from 'drizzle-orm';
import { AccessibilityInfo, DeviceEventEmitter } from 'react-native';

import { openAppDatabase } from './storage/appDatabase';
import { studyAiThreads } from './studyAi/threads';
import { editorPage, typeInEditor } from './test/editorPage';
import { acceptIdToken, contentServer, network, setOffline, speech, user } from './test/fakes';
import { reachesThePhone } from './test/onThePhone';
import { openReport, pressInReport, reportDialog, reportOpen, sendReport, writeInReport } from './test/report';
import { act, configure, fireEvent, renderRouter, screen, waitFor, within } from './test/router';
import { signedIn } from './test/signedIn';

// The tests run as iOS, which has no back button.
jest.mock('react-native/Libraries/Utilities/BackHandler', () =>
  jest.requireActual('react-native/Libraries/Utilities/BackHandler.android'),
);

// Storage, the editor's page and the agent do their real work here, which a busy machine slows.
configure({ asyncUtilTimeout: 10_000 });

const option = (text: string, correct: boolean, noteId: string, why = '') => ({ text, correct, noteId, why });

const KREBS = {
  kind: 'fact',
  question: 'Where does the Krebs cycle run?',
  topic: 'where the Krebs cycle runs',
  sourceId: 'krebs',
  answer: 'In the matrix.',
  explanation: 'its enzymes sit in the matrix.',
  options: [
    option('The matrix', true, 'krebs'),
    option('The cristae', false, 'etc', 'they hold the electron transport chain.'),
    option('The intermembrane space', false, 'etc'),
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
    option('There’s more inner membrane', true, 'mito'),
    option('There’s more room for the Krebs cycle', false, 'krebs'),
    option('Protons build up there', false, 'etc'),
  ],
};

let db: Database;
let asked: { preset: string; request: any }[];
let marking: object;

function note(id: string, title: string, text: string, topicId: string) {
  createDocument(db, {
    id,
    userId: user.id,
    contentType: 'note',
    title,
    content: text,
    topicId,
    tags: [],
    reviewData: { easeFactor: 2.3, interval: 4, repetitions: 3, nextReviewDate: '2026-12-01T09:00:00.000Z' },
  });
}

beforeEach(async () => {
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.delete(content).run();
  await signedIn();
  network.server = contentServer();
  createDocument(db, { id: 'cells', userId: user.id, contentType: 'deck', title: 'Cell Biology' });
  createDocument(db, { id: 'energy', userId: user.id, contentType: 'deck', title: 'Energy' });
  createDocument(db, { id: 'empty', userId: user.id, contentType: 'deck', title: 'Latin' });
  note('mito', 'Mitochondria', 'See [[krebs|Krebs cycle]].\n\nCristae fold the inner membrane.', 'cells');
  note('krebs', 'Krebs cycle', 'Runs in the matrix.', 'cells');
  note('etc', 'Electron transport chain', 'Sits on the cristae.', 'energy');
  asked = [];
  marking = { verdict: 'right', points: [] };
  writes(KREBS);
});

/** The model writes these questions, and marks a typed answer as `marking` says. */
function writes(...questions: object[]) {
  network.model = (preset, prompt) => {
    asked.push({ preset, request: JSON.parse(prompt) });
    return JSON.stringify(preset === 'quiz-questions' ? { questions } : marking);
  };
}

const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));
const choose = (name: string | RegExp) => fireEvent.press(screen.getByRole('radio', { name }));
const answerField = () => screen.getByLabelText('Your answer');
const quizAsks = () => asked.filter((each) => each.preset === 'quiz-questions');

async function openDeck(id = 'cells') {
  await renderRouter('./src/app', { initialUrl: `/deck/${id}` });
  jest.useRealTimers();
}

function createPage(text = 'The Krebs cycle runs in the matrix.') {
  createDocument(db, {
    id: 'week-3',
    userId: user.id,
    contentType: 'page',
    title: 'Week 3',
    content: { type: 'doc', content: [{ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }] },
  });
}

async function openPage() {
  await renderRouter('./src/app', { initialUrl: '/page/week-3' });
  jest.useRealTimers();
}

async function startQuiz(...questions: object[]) {
  if (questions.length) writes(...questions);
  await openDeck();
  await press('Quiz me');
  await screen.findByText(/^Question 1 of/);
}

function held() {
  let release!: () => void;
  const until = new Promise<void>((resolve) => (release = resolve));
  return { until, release };
}

describe('starting a quiz', () => {
  test('Quiz me on a deck asks about its notes, with wrong options from the user’s other notes', async () => {
    await startQuiz();

    expect(screen.getByRole('header', { name: 'Cell Biology · from 2 notes' })).toBeVisible();
    expect(screen.getByText('Where does the Krebs cycle run?')).toBeVisible();
    expect(within(screen.getByLabelText('Choices')).getAllByRole('radio')).toHaveLength(3);
    const [{ request }] = quizAsks();
    expect(request.material.map((item: { id: string }) => item.id).sort()).toEqual(['krebs', 'mito']);
    expect(request.otherNotes.map((other: { id: string }) => other.id)).toEqual(['etc']);
  });

  test('Quiz me on a note covers the notes it links to, and what is written in it but not saved', async () => {
    writes(CRISTAE);
    await renderRouter('./src/app', { initialUrl: '/note/mito' });
    await editorPage();
    jest.useRealTimers();
    await typeInEditor('More cristae make more ATP.');
    await reachesThePhone(db, 'More cristae make more ATP.');

    await press('Quiz me');

    expect(await screen.findByRole('header', { name: 'Mitochondria · from 2 notes' })).toBeVisible();
    await waitFor(() => expect(quizAsks()).toHaveLength(1));
    const { material } = quizAsks()[0].request;
    expect(material.map((item: { id: string }) => item.id).sort()).toEqual(['krebs', 'mito']);
    expect(material.find((item: { id: string }) => item.id === 'mito').content).toContain('More cristae make more ATP.');
  });

  test('Quiz me on a page asks about its text, and Done goes back to it', async () => {
    createPage();
    writes({ ...KREBS, sourceId: 'week-3', options: KREBS.options.map((each) => (each.correct ? { ...each, noteId: 'week-3' } : each)) });
    await openPage();

    await press('Quiz me');

    expect(await screen.findByRole('header', { name: 'Week 3 · from the page' })).toBeVisible();
    await choose('The matrix');
    await press('See results');
    await press('Done');
    await waitFor(() => expect(screen).toHavePathname('/page/week-3'));
    expect(quizAsks()[0].request.material).toMatchObject([{ id: 'week-3', content: 'The Krebs cycle runs in the matrix.' }]);
  });

  test.each([
    '1',
    'null',
    '{',
    '{"kind":"deck"}',
    '{"kind":"deck","deckId":"cells","noteIds":[3]}',
    '{"kind":"notes","topic":"Cells","notes":[null]}',
    '{"kind":"selection","text":3}',
    '{"kind":"planet"}',
  ])('a link to a quiz on %s says there is nothing to quiz on', async (scope) => {
    await renderRouter('./src/app', { initialUrl: `/quiz?scope=${encodeURIComponent(scope)}` });

    expect(screen.getByRole('header', { name: 'Nothing to quiz on' })).toBeVisible();
  });

  test('Quiz me is off while offline, and says why', async () => {
    await openDeck();
    expect(screen.getByRole('button', { name: 'Quiz me' })).toBeEnabled();

    await act(async () => setOffline(true));

    expect(screen.getByRole('button', { name: 'Quiz me' })).toBeDisabled();
    expect(screen.getByText('Quiz me needs a connection.')).toBeVisible();
  });

  test('a page with no text says to write on it in the web app, as notes don’t make it one to quiz on', async () => {
    createPage('');
    await openPage();
    await press('Quiz me');

    expect(await screen.findByRole('header', { name: 'Nothing to quiz on' })).toBeVisible();
    expect(screen.getByText('There’s nothing on this page to quiz you on yet. Write on it in the web app, then try again.')).toBeVisible();
    expect(quizAsks()).toEqual([]);
  });

  test('a quiz on a page says it is from the page while its questions are written, and when they can’t be', async () => {
    createPage();
    const reply = held();
    network.heldPath = { path: '/ai/completion', until: reply.until };
    network.modelFails = true;
    await openPage();

    await press('Quiz me');

    expect(await screen.findByText('Writing questions from this page…')).toBeVisible();
    await act(async () => reply.release());
    expect(await screen.findByText('Study AI couldn’t write a quiz from this page. Try again in a moment.')).toBeVisible();
  });

  test('Quiz me and Study AI on a page are off while offline, and say why', async () => {
    createPage();
    await openPage();
    expect(screen.getByRole('button', { name: 'Quiz me' })).toBeEnabled();

    await act(async () => setOffline(true));

    expect(screen.getByRole('button', { name: 'Quiz me' })).toBeDisabled();
    expect(screen.getByText('Quiz me needs a connection.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Study AI needs a connection' })).toBeDisabled();
  });

  test('a deck with nothing written says there is nothing to quiz on', async () => {
    await openDeck('empty');
    await press('Quiz me');

    expect(await screen.findByRole('header', { name: 'Nothing to quiz on' })).toBeVisible();
    await press('Close');
    await waitFor(() => expect(screen).toHavePathname('/deck/empty'));
    expect(quizAsks()).toEqual([]);
  });

  test('questions that can’t be written say so, and are asked for again with Try again', async () => {
    network.modelFails = true;
    await openDeck();
    await press('Quiz me');
    expect(await screen.findByText('Study AI couldn’t write a quiz from these notes. Try again in a moment.')).toBeVisible();

    network.modelFails = false;
    await press('Try again');

    expect(await screen.findByText('Where does the Krebs cycle run?')).toBeVisible();
  });
});

describe('answering', () => {
  test('a wrong choice is called not quite, with why it’s wrong and the answer', async () => {
    await startQuiz();

    await choose('The cristae');

    expect(screen.getByText('Not quite')).toBeVisible();
    expect(screen.getByText('They hold the electron transport chain.')).toBeVisible();
    expect(screen.getByText('The answer: Its enzymes sit in the matrix.')).toBeVisible();
    expect(screen.getByRole('radio', { name: /^The matrix/ })).toHaveAccessibleName('The matrix, the right answer');
    expect(screen.getByText('0 right · 1 to work on')).toBeVisible();
  });

  test('a right choice is called right, with why', async () => {
    await startQuiz();

    await choose('The matrix');

    expect(screen.getByText('Right')).toBeVisible();
    expect(screen.getByText('Right: Its enzymes sit in the matrix.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'See results' })).toBeVisible();
  });

  test('a why is answered in your own words, marked by Study AI, and counts as right once you say it was', async () => {
    marking = { verdict: 'partly', points: [{ kind: 'got', text: 'more membrane' }, { kind: 'missed', text: 'the electron transport chain' }] };
    await startQuiz(CRISTAE);
    expect(screen.queryByRole('radio', { name: 'There’s more inner membrane' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Check answer' })).toBeDisabled();

    await fireEvent.changeText(answerField(), 'It has more membrane');
    await press('Check answer');

    expect(await screen.findByText('Partly right')).toBeVisible();
    expect(asked.at(-1)!.request).toMatchObject({ response: 'It has more membrane', note: { title: 'Mitochondria' } });
    expect(screen.getByText('It has more membrane')).toBeVisible();
    expect(screen.getByText('Missed: The electron transport chain')).toBeVisible();

    await press('I was right');
    expect(screen.getByText('Right')).toBeVisible();
    expect(screen.getByText('1 right · 0 to work on')).toBeVisible();
  });

  test('a right choice after Show choices counts as partly right', async () => {
    await startQuiz(CRISTAE);

    await press('Show choices');
    await choose('There’s more inner membrane');

    expect(screen.getByText('Right, with choices')).toBeVisible();
    expect(screen.getByText('0 right · 1 to work on')).toBeVisible();
  });

  test('I don’t know shows the answer', async () => {
    await startQuiz(CRISTAE);

    await press('I don’t know');

    expect(screen.getByText('You skipped this one')).toBeVisible();
    expect(screen.getByText('The answer: More inner membrane holds more electron transport chains.')).toBeVisible();
    expect(screen.queryByText('Your answer')).toBeNull();
  });

  test('the switch asks in Mixed, Quick check or Own words', async () => {
    await startQuiz(CRISTAE, KREBS);
    expect(screen.getByRole('radio', { name: 'Mixed' })).toBeChecked();
    expect(answerField()).toBeVisible();

    await choose('Quick check');
    expect(screen.getByRole('radio', { name: 'There’s more inner membrane' })).toBeVisible();
    expect(screen.getByText('All multiple choice')).toBeVisible();
    await choose('There’s more inner membrane');
    await press('Next question');

    await choose('Own words');
    expect(screen.getByText('Where does the Krebs cycle run?')).toBeVisible();
    expect(answerField()).toBeVisible();
  });

  test('an answer that can’t be marked says so, and is sent again with what was typed', async () => {
    await startQuiz(CRISTAE);
    await fireEvent.changeText(answerField(), 'It has more membrane');
    network.modelFails = true;
    await press('Check answer');
    expect(await screen.findByText('Study AI couldn’t check your answer. Try again.')).toBeVisible();
    expect(answerField()).toHaveDisplayValue('It has more membrane');

    network.modelFails = false;
    await press('Check answer');

    expect(await screen.findByText('Right')).toBeVisible();
    expect(screen.queryByText('Study AI couldn’t check your answer. Try again.')).toBeNull();
  });

  test('an answer can be dictated', async () => {
    await startQuiz(CRISTAE);

    await press('Dictate');
    await waitFor(() => expect(speech.listening).toBe(true));
    await act(async () => speech.say('It has more membrane'));
    await act(async () => speech.say('so more ATP'));
    expect(screen.getByRole('button', { name: 'Check answer' })).toBeDisabled();
    await press('Stop');

    expect(answerField()).toHaveDisplayValue('It has more membrane so more ATP');
    await press('Check answer');
    expect(await screen.findByText('Right')).toBeVisible();
    expect(asked.at(-1)!.request.response).toBe('It has more membrane so more ATP');
  });

  test('a note still listening, or about to, stops for a quiz on it, which can then be dictated to', async () => {
    writes(CRISTAE);
    await renderRouter('./src/app', { initialUrl: '/note/mito' });
    await editorPage();
    jest.useRealTimers();
    await press('Dictate');
    await waitFor(() => expect(speech.listening).toBe(true));

    await press('Quiz me');
    await screen.findByText('Question 1 of 1');
    await waitFor(() => expect(speech.listening).toBe(false));
    await press('Dictate');
    await waitFor(() => expect(speech.listening).toBe(true));
    await act(async () => speech.say('It has more membrane'));

    expect(answerField()).toHaveDisplayValue('It has more membrane');
    await press('Stop');
    await press('End quiz');
    await fireEvent.press(screen.getAllByRole('button', { name: 'End quiz' }).at(-1)!);
    await waitFor(() => expect(screen).toHavePathname('/note/mito'));

    const permission = held();
    speech.permissionHeld = permission.until;
    const started = speech.startedWith.length;
    await press('Dictate');
    await press('Quiz me');
    await screen.findByText('Question 1 of 1');
    await act(async () => permission.release());
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(speech.startedWith).toHaveLength(started);
  });

  test('dictation stops once its question is answered another way', async () => {
    await startQuiz(CRISTAE);
    await press('Dictate');
    await waitFor(() => expect(speech.listening).toBe(true));

    await press('Show choices');

    await waitFor(() => expect(speech.listening).toBe(false));
  });

  test('no answer is taken once the connection drops, and the quiz says so', async () => {
    await startQuiz();

    await act(async () => setOffline(true));

    expect(screen.getByText('The quiz needs a connection. It carries on when you’re back online.')).toBeVisible();
    expect(screen.getByRole('radio', { name: 'The matrix' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'I don’t know' })).toBeDisabled();

    await act(async () => setOffline(false));
    await choose('The matrix');
    expect(screen.getByText('Right')).toBeVisible();
  });
});

describe('a finished quiz', () => {
  async function finish() {
    await startQuiz(KREBS, CRISTAE);
    await choose('The matrix');
    await press('Next question');
    await press('I don’t know');
    await press('See results');
  }

  test('shows the score and each gap by its question', async () => {
    await finish();

    expect(screen.getByRole('header', { name: '1 of 2 right' })).toBeVisible();
    expect(screen.getByText('Strong on where the Krebs cycle runs. One gap to work on.')).toBeVisible();
    const gaps = within(screen.getByLabelText('Gaps'));
    expect(gaps.getByText('Why does a muscle cell have more cristae than a skin cell?')).toBeVisible();
    expect(gaps.getByText('Mitochondria')).toBeVisible();
    expect(gaps.queryByText('Where does the Krebs cycle run?')).toBeNull();
  });

  test('is saved as a Study AI conversation, and changes no note, revision date or review', async () => {
    const notes = () => ['mito', 'krebs', 'etc'].map((id) => getDocument(db, user.id, id));
    const before = notes();

    await finish();

    await waitFor(() => expect(studyAiThreads(db, user.id).map((thread) => thread.name)).toEqual(['Cell Biology quiz']));
    const agent = createStudyAgent({ storage: databaseStorage(db), userId: () => user.id, ai: {} as never, api: {} as never });
    await waitFor(async () =>
      expect(await agent.threadHistory(studyAiThreads(db, user.id)[0].id)).toMatchObject([
        { role: 'user', content: 'Quiz me on Cell Biology' },
        {
          role: 'quiz-summary',
          record: { scope: { kind: 'deck', deckId: 'cells' }, questions: [{ outcome: 'right', response: 'The matrix' }, { outcome: 'skipped' }] },
        },
      ]),
    );
    expect(notes()).toEqual(before);
    expect(reviews(db, user.id)).toEqual([]);
  });

  test('Play again asks new questions on the same notes, and Done goes back to the deck without asking', async () => {
    await finish();
    writes(CRISTAE);

    await press('Play again');
    expect(await screen.findByText('Question 1 of 1')).toBeVisible();
    await press('I don’t know');
    await press('See results');
    expect(quizAsks().at(-1)!.request.material).toHaveLength(2);
    await press('Done');

    await waitFor(() => expect(screen).toHavePathname('/deck/cells'));
    await waitFor(() => expect(studyAiThreads(db, user.id)).toHaveLength(2));
  });
});

describe('a finished quiz the phone can’t save', () => {
  beforeEach(() => {
    db.run(sql`create trigger full before insert on content when new.content_type = 'thread' begin select raise(abort, 'database or disk is full'); end`);
  });
  afterEach(() => {
    db.run(sql`drop trigger full`);
  });

  test('says so, and asks before it closes or is played again', async () => {
    await startQuiz();
    await choose('The matrix');
    await press('See results');

    expect(await screen.findByText('The quiz couldn’t be saved to Study AI.')).toBeVisible();
    await press('Done');

    expect(screen.getByText('Your answer won’t be saved.')).toBeVisible();
    expect(screen).toHavePathname('/quiz');
    await press('Keep going');

    await press('Play again');
    expect(screen.getByText('Your answer won’t be saved.')).toBeVisible();
    expect(quizAsks()).toHaveLength(1);
    await fireEvent.press(screen.getAllByRole('button', { name: 'End quiz' }).at(-1)!);
    expect(await screen.findByText('Question 1 of 1')).toBeVisible();
    expect(quizAsks()).toHaveLength(2);
  });
});

test('a screen reader is taken to the verdict, the next question and the results', async () => {
  const moved = jest.mocked(AccessibilityInfo.sendAccessibilityEvent);
  moved.mockClear();
  // Jest's Text hands its ref a component, whose text is its children.
  const takenTo = () => moved.mock.calls.filter(([, event]) => event === 'focus').at(-1)?.[0] as unknown as { props: { children: string } } | undefined;
  await startQuiz(KREBS, CRISTAE);
  expect(takenTo()).toBeUndefined();

  await choose('The matrix');
  expect(takenTo()?.props.children).toBe('Right');
  await press('Next question');
  expect(takenTo()?.props.children).toBe('Why does a muscle cell have more cristae than a skin cell?');
  await press('I don’t know');
  expect(takenTo()?.props.children).toBe('Here’s the answer');
  await press('See results');
  expect(takenTo()?.props.children).toBe('1 of 2 right');
});

describe('closing a quiz', () => {
  // As Android sends its back button and back gesture.
  const pressBack = () => act(async () => void DeviceEventEmitter.emit('hardwareBackPress'));
  const asking = () => screen.queryByRole('header', { name: 'End this quiz?' });

  test.each([
    ['End quiz', () => press('End quiz')],
    ['Android’s back button', pressBack],
  ])('%s closes at once while nothing is answered', async (_, leave) => {
    await startQuiz();

    await leave();

    await waitFor(() => expect(screen).toHavePathname('/deck/cells'));
    expect(asking()).toBeNull();
  });

  test.each([
    ['End quiz', () => press('End quiz')],
    ['Android’s back button', pressBack],
  ])('%s asks first with an answer given, and goes on or ends as told, saving nothing', async (_, leave) => {
    await startQuiz(KREBS, CRISTAE);
    await choose('The matrix');

    await leave();
    expect(asking()).toBeVisible();
    expect(screen.getByText('Your answer won’t be saved.')).toBeVisible();
    await press('Keep going');
    expect(asking()).toBeNull();
    expect(screen.getByText('Right')).toBeVisible();

    await leave();
    await fireEvent.press(screen.getAllByRole('button', { name: 'End quiz' }).at(-1)!);
    await waitFor(() => expect(screen).toHavePathname('/deck/cells'));
    expect(studyAiThreads(db, user.id)).toEqual([]);
  });

  test.each([
    ['End quiz', () => press('End quiz')],
    ['Android’s back button', pressBack],
  ])('%s asks first about words still being heard, and stops listening', async (_, leave) => {
    await startQuiz(CRISTAE);
    await press('Dictate');
    await waitFor(() => expect(speech.listening).toBe(true));
    await act(async () => speech.say('It has more membrane', false));

    await leave();

    expect(asking()).toBeVisible();
    expect(screen.getByText('Your answer won’t be saved.')).toBeVisible();
    await waitFor(() => expect(speech.listening).toBe(false));
    await press('Keep going');
    expect(answerField()).toHaveDisplayValue('It has more membrane');
  });

  test('asks first about an answer typed and not checked yet', async () => {
    await startQuiz(CRISTAE);
    await fireEvent.changeText(answerField(), 'It has more membrane');

    await press('End quiz');

    expect(asking()).toBeVisible();
  });
});

describe('reporting', () => {
  const reported = () => network.reports as { kind: string; answer: string; message?: string; comment?: string }[];

  test('a question is reported as it is asked, without giving its answer away, and is then still there to answer', async () => {
    await startQuiz();

    await openReport('Report question');
    expect(reportDialog().getByText(/The report holds this question and anything you write here/)).toBeVisible();
    expect(reportDialog().getByText(/can repeat some of your notes\. No other part of them is sent/)).toBeVisible();
    await writeInReport('This is cruel.');
    await sendReport();

    const [{ kind, answer, message, comment }] = reported();
    expect({ kind, message, comment }).toEqual({ kind: 'quizQuestion', message: undefined, comment: 'This is cruel.' });
    for (const asked of [KREBS.question, ...KREBS.options.map(({ text }) => text)]) expect(answer).toContain(asked);
    expect(answer).not.toMatch(/right answer|enzymes|electron transport/);
    await choose('The matrix');
    expect(screen.getByText('1 right · 0 to work on')).toBeVisible();
  });

  test('a question answered in your own words is reported without its choices, or what is being written', async () => {
    await startQuiz(CRISTAE);
    await fireEvent.changeText(answerField(), 'It has more');

    await openReport('Report question');
    await sendReport();

    expect(reported()).toEqual([{ kind: 'quizQuestion', answer: CRISTAE.question }]);
    expect(answerField()).toHaveDisplayValue('It has more');
  });

  test('a question answered is reported with the choice made and what is said of it, all of which the app shows first', async () => {
    await startQuiz();
    await choose('The cristae');

    await openReport('Report question');
    expect(reportDialog().getByText(/this question, your answer and anything you write here/)).toBeVisible();
    expect(reportDialog().getByText('The cristae')).toBeVisible();
    await sendReport();

    const [{ answer, message }] = reported();
    expect(message).toBe('The cristae');
    for (const said of ['Not quite', 'They hold the electron transport chain.', 'The answer: Its enzymes sit in the matrix.']) {
      expect(answer).toContain(said);
    }
    expect(screen.getByRole('button', { name: 'See results' })).toBeVisible();
  });

  test('a typed answer that was marked is reported with what Study AI says of it, and can still be counted as right', async () => {
    marking = { verdict: 'partly', points: [{ kind: 'missed', text: 'the electron transport chain' }] };
    await startQuiz(CRISTAE);
    await fireEvent.changeText(answerField(), 'It has more membrane');
    await press('Check answer');
    await screen.findByText('Partly right');

    await openReport('Report question');
    await sendReport();

    expect(reported()).toEqual([
      { kind: 'quizQuestion', answer: `${CRISTAE.question}\n\nPartly right\nMissed: The electron transport chain`, message: 'It has more membrane' },
    ]);
    await press('I was right');
    expect(screen.getByText('1 right · 0 to work on')).toBeVisible();
  });

  test('a mark that comes while a report is written leaves the report as it was opened', async () => {
    const reply = held();
    await startQuiz(CRISTAE);
    await fireEvent.changeText(answerField(), 'It has more membrane');
    network.heldPath = { path: '/ai/completion', until: reply.until };
    await press('Check answer');
    await openReport('Report question');
    await writeInReport('This is cruel.');

    await act(async () => reply.release());
    await screen.findByText('Right');
    await sendReport();

    expect(reported()).toEqual([{ kind: 'quizQuestion', answer: CRISTAE.question, comment: 'This is cruel.' }]);
  });

  test('a report of a question that can’t be sent says so, and the quiz is as it was', async () => {
    network.reportFails = 500;
    await startQuiz();
    await openReport('Report question');

    await pressInReport('Send report');

    expect(await screen.findByText(/Your report couldn’t be sent/)).toBeVisible();
    await pressInReport('Cancel');
    await waitFor(() => expect(reportOpen()).toBe(false));
    expect(screen.getByText('Question 1 of 1')).toBeVisible();
  });
});
