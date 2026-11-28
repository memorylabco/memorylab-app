import type { BrowserContext } from '@playwright/test';

import { expect, test } from '../../storage/browser/fixtures';
import { fakeAiRoute } from '../../studyAi/browser/fakeAiRoute';

const TOKEN = 'browser-token';
const API = 'http://localhost:7072/api';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST',
  'Access-Control-Allow-Headers': 'content-type, x-user-auth',
};

const option = (text: string, correct: boolean, noteId: string, why = '') => ({ text, correct, noteId, why });

const QUESTIONS = [
  {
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
    ],
    card: { front: 'Where does the Krebs cycle run?', back: 'In the matrix.' },
  },
  {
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
    card: { front: 'What on the inner membrane makes ATP?', back: 'The electron transport chain.' },
  },
];

const MARKED = {
  verdict: 'partly',
  points: [
    { kind: 'got', text: 'muscle cells need much more ATP.' },
    { kind: 'missed', text: 'the membrane holds the electron transport chain and ATP synthase.' },
  ],
};

/** The completion endpoint's quiz presets, answered by preset; registered after `fakeAiRoute`, so it comes first. */
async function quizPresets(context: BrowserContext) {
  const sent: string[] = [];
  await context.route(`${API}/ai/completion`, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if ((await request.headerValue('x-user-auth')) !== TOKEN) return route.fulfill({ status: 401, headers: cors });
    const { preset } = request.postDataJSON() as { preset?: string };
    sent.push(preset ?? '');
    const text = preset === 'quiz-questions' ? { questions: QUESTIONS } : preset === 'quiz-marking' ? MARKED : null;
    if (!text) return route.fulfill({ status: 500, headers: cors, body: 'Not a quiz preset' });
    return route.fulfill({
      status: 200,
      headers: { ...cors, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: JSON.stringify(text) }),
    });
  });
  return sent;
}

test('runs a quiz on a deck in this browser, adds a gap’s card to its note, and keeps the result as a thread', async ({
  api,
  context,
  tabs,
}, testInfo) => {
  api.accept(TOKEN);
  await fakeAiRoute(context, TOKEN);
  const presets = await quizPresets(context);
  const tab = await tabs.openApp('/decks/cells', { token: TOKEN });
  await tab.holds();
  await tab.write('createDocument', { id: 'cells', userId: 'alice', contentType: 'deck', title: 'Cell Biology' });
  await tab.write('createNote', 'alice', 'mito', {
    title: 'Mitochondria',
    content: 'Cristae fold the inner membrane.',
    tags: [],
    topicId: 'cells',
  });
  await tab.write('createNote', 'alice', 'krebs', {
    title: 'Krebs cycle',
    content: 'Runs in the matrix.',
    tags: [],
    topicId: 'cells',
  });
  await tab.write('createNote', 'alice', 'etc', {
    title: 'Electron transport chain',
    content: 'Sits on the cristae.',
    tags: [],
    topicId: null,
  });
  const before = await tab.read('allNotes', 'alice');
  const page = tab.page;

  await page.getByRole('button', { name: 'Quiz me' }).click();
  const quiz = page.getByRole('dialog', { name: 'Cell Biology · from 2 notes' });
  await expect(quiz.getByText('Where does the Krebs cycle run?')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('quiz-question.png') });

  await quiz.getByRole('radio', { name: 'The cristae' }).click();
  await quiz.getByRole('button', { name: 'Make a flashcard for this' }).click();
  await expect(quiz.getByRole('button', { name: 'Flashcard added' })).toBeVisible();
  await quiz.getByRole('button', { name: 'Next question' }).click();
  await quiz.getByRole('textbox', { name: 'Your answer' }).fill('Muscles need more energy.');
  await quiz.getByRole('button', { name: 'Check answer' }).click();
  await expect(quiz.getByText('Partly right')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('quiz-marked.png') });
  await quiz.getByRole('button', { name: 'See results' }).click();
  await expect(quiz.getByRole('heading', { name: '0 of 2 right' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('quiz-summary.png') });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: testInfo.outputPath('quiz-summary-dark.png') });
  await page.emulateMedia({ colorScheme: 'light' });

  await quiz.getByRole('button', { name: 'Ask why in Study AI' }).click();
  const panel = page.getByRole('complementary', { name: 'Study AI' });
  await expect(panel.getByText('0 of 2 right')).toBeVisible({ timeout: 15_000 });
  await expect(panel.getByRole('button', { name: /Cell Biology quiz/ })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('quiz-thread.png') });

  expect((await tab.read('getDocument', 'alice', 'krebs'))?.flashcard).toEqual({
    front: 'Where does the Krebs cycle run?',
    back: 'In the matrix.',
    hint: '',
  });
  const after = await tab.read('allNotes', 'alice');
  for (const note of before) expect(after.find((n) => n.id === note.id)?.reviewData).toEqual(note.reviewData);
  expect(await tab.read('reviews', 'alice')).toEqual([]);
  expect(presets).toEqual(['quiz-questions', 'quiz-marking']);
});
