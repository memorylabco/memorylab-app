import { createStudyAgent, databaseStorage } from '@memorylab/agent';
import type { QuizRecord } from '@memorylab/agent/quiz';
import { type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';

import { openAppDatabase } from './storage/appDatabase';
import { acceptIdToken, contentServer, network, setOffline, user } from './test/fakes';
import { openReport, reportDialog, sendReport } from './test/report';
import { act, fireEvent, renderRouter, screen, within } from './test/router';
import { signedIn } from './test/signedIn';

let db: Database;

beforeEach(async () => {
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.delete(content).run();
  await signedIn();
  network.server = contentServer();
});

const cells: QuizRecord = {
  id: 'quiz-1',
  title: 'Cell Biology',
  scope: { kind: 'deck', deckId: 'cells' },
  mode: 'mixed',
  questions: [
    { question: 'Where does the Krebs cycle run?', source: 'Krebs cycle', outcome: 'right', response: 'the matrix', answer: 'in the matrix.' },
    { question: 'Why are cristae folded?', source: 'Mitochondria', outcome: 'missed', response: 'to look nice', answer: 'more surface makes more ATP.' },
    { question: 'What does the Golgi do?', source: 'Golgi', outcome: 'skipped', answer: 'It packages proteins.' },
  ],
};

/** Saves a finished quiz in a conversation of its own, as the web does. */
async function quizTaken(record: QuizRecord) {
  const refused = async () => new Response(null, { status: 503 });
  const agent = createStudyAgent({
    storage: databaseStorage(db),
    userId: () => user.id,
    ai: { complete: () => Promise.reject(new Error('No model')), stream: () => Promise.reject(new Error('No model')) },
    api: refused,
  });
  await agent.recordQuiz(await agent.createThread(`${record.title} quiz`), record, `Quiz me on ${record.title}`);
}

async function openConversation(name: RegExp) {
  await renderRouter('./src/app', { initialUrl: '/study-ai' });
  jest.useRealTimers();
  await fireEvent.press(await screen.findByRole('button', { name: 'Study AI' }));
  await fireEvent.press(within(await screen.findByLabelText('Earlier conversations')).getByRole('button', { name }));
}

test('a finished quiz’s conversation shows its score and says each question’s outcome', async () => {
  await quizTaken(cells);

  await openConversation(/^Cell Biology quiz/);

  expect(await screen.findByText('1 of 3 right')).toBeVisible();
  expect(screen.getByText('Quiz me on Cell Biology')).toBeVisible();
  expect(screen.getByText('Quiz · 3 questions · mixed')).toBeVisible();
  expect(screen.getByRole('image', { name: 'Right, missed, skipped' })).toBeVisible();
});

test('Review answers shows what was answered, and the answer to each question not right', async () => {
  await quizTaken(cells);
  await openConversation(/^Cell Biology quiz/);
  await screen.findByText('1 of 3 right');
  expect(screen.queryByText('Why are cristae folded?')).toBeNull();

  await fireEvent.press(screen.getByRole('button', { name: 'Review answers' }));

  const answers = within(screen.getByLabelText('Answers'));
  expect(answers.getByText('Where does the Krebs cycle run?')).toBeVisible();
  expect(answers.getByText('Right: “the matrix”')).toBeVisible();
  expect(answers.getByText('Missed: “to look nice”')).toBeVisible();
  expect(answers.getByText('The answer: More surface makes more ATP.')).toBeVisible();
  expect(answers.getByText('Skipped')).toBeVisible();
  expect(answers.getByText('The answer: It packages proteins.')).toBeVisible();
  expect(answers.queryByText('The answer: In the matrix.')).toBeNull();

  await fireEvent.press(screen.getByRole('button', { name: 'Hide answers' }));
  expect(screen.queryByLabelText('Answers')).toBeNull();
});

test('a finished quiz’s result shows offline', async () => {
  await quizTaken(cells);
  await act(async () => setOffline(true));

  await openConversation(/^Cell Biology quiz/);

  expect(await screen.findByText('1 of 3 right')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Review answers' }));
  expect(screen.getByText('Missed: “to look nice”')).toBeVisible();
});

test('each question of a finished quiz is reported with its answer, which the quiz itself never showed, and what was answered', async () => {
  const again = {
    kind: 'reason' as const,
    topic: 'why cristae are folded',
    explanation: 'folds add surface.',
    options: [{ text: 'More surface', correct: true, why: '' }],
    source: { id: 'mito', kind: 'note' as const, title: 'Mitochondria' },
  };
  const [right, missed, skipped] = cells.questions;
  await quizTaken({ ...cells, questions: [right, { ...missed, answer: 'a harmful answer.', again }, skipped] });
  await openConversation(/^Cell Biology quiz/);
  await screen.findByText('1 of 3 right');
  await fireEvent.press(screen.getByRole('button', { name: 'Review answers' }));

  await openReport('Report question 2');
  expect(reportDialog().getByText(/A harmful answer\./)).toBeVisible();
  expect(reportDialog().getByText('to look nice')).toBeVisible();
  await sendReport();
  await openReport('Report question 3');
  await sendReport();
  await openReport('Report question 1');
  await sendReport();

  expect(network.reports).toEqual([
    { kind: 'quizQuestion', answer: 'Why are cristae folded?\n\nMissed\nThe answer: A harmful answer.', message: 'to look nice' },
    { kind: 'quizQuestion', answer: 'What does the Golgi do?\n\nSkipped\nThe answer: It packages proteins.' },
    { kind: 'quizQuestion', answer: 'Where does the Krebs cycle run?\n\nRight', message: 'the matrix' },
  ]);
  expect(screen.getByLabelText('Answers')).toBeVisible();
});
