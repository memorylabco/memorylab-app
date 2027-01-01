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
async function quizPresets(context: BrowserContext, questions = QUESTIONS) {
  const sent: string[] = [];
  await context.route(`${API}/ai/completion`, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if ((await request.headerValue('x-user-auth')) !== TOKEN) return route.fulfill({ status: 401, headers: cors });
    const { preset } = request.postDataJSON() as { preset?: string };
    sent.push(preset ?? '');
    const text = preset === 'quiz-questions' ? { questions } : preset === 'quiz-marking' ? MARKED : null;
    if (!text) return route.fulfill({ status: 500, headers: cors, body: 'Not a quiz preset' });
    return route.fulfill({
      status: 200,
      headers: { ...cors, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: JSON.stringify(text) }),
    });
  });
  return sent;
}

test('runs a quiz on a deck in this browser, writes nothing to its notes, and keeps the result as a thread', async ({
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
  await expect(quiz.getByRole('button', { name: /card/i })).toHaveCount(0);
  await quiz.getByRole('button', { name: 'Next question' }).click();
  await quiz.getByRole('textbox', { name: 'Your answer' }).fill('Muscles need more energy.');
  await quiz.getByRole('button', { name: 'Check answer' }).click();
  await expect(quiz.getByText('Partly right')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('quiz-marked.png') });
  await quiz.getByRole('button', { name: 'See results' }).click();
  await expect(quiz.getByRole('heading', { name: '0 of 2 right' })).toBeVisible();
  await expect(quiz.getByRole('button', { name: /card/i })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('quiz-summary.png') });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: testInfo.outputPath('quiz-summary-dark.png') });
  await page.emulateMedia({ colorScheme: 'light' });

  await quiz.getByRole('button', { name: 'Ask why in Study AI' }).click();
  const panel = page.getByRole('complementary', { name: 'Study AI' });
  await expect(panel.getByText('0 of 2 right')).toBeVisible({ timeout: 15_000 });
  await expect(panel.getByRole('button', { name: /Cell Biology quiz/ })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('quiz-thread.png') });

  const after = await tab.read('allNotes', 'alice');
  // Sync gives each note an ETag while the quiz runs.
  for (const note of before) {
    expect({ ...after.find((n) => n.id === note.id), serverEtag: undefined }).toEqual({ ...note, serverEtag: undefined });
  }
  expect(await tab.read('reviews', 'alice')).toEqual([]);
  expect(presets).toEqual(['quiz-questions', 'quiz-marking']);
});

test('a question missed in a quiz is asked again from an answer about it, by the keyboard alone, and its result joins the thread', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  await quizPresets(context);
  const tab = await tabs.openApp('/decks/cells', { token: TOKEN });
  await tab.holds();
  await tab.write('createDocument', { id: 'cells', userId: 'alice', contentType: 'deck', title: 'Cell Biology' });
  await tab.write('createNote', 'alice', 'mito', { title: 'Mitochondria', content: 'Cristae fold the inner membrane.', tags: [], topicId: 'cells' });
  await tab.write('createNote', 'alice', 'krebs', { title: 'Krebs cycle', content: 'Runs in the matrix.', tags: [], topicId: 'cells' });
  await tab.write('createNote', 'alice', 'etc', { title: 'Electron transport chain', content: 'Sits on the cristae.', tags: [], topicId: null });
  const { page } = tab;
  await page.getByRole('button', { name: 'Quiz me' }).click();
  const quiz = page.getByRole('dialog', { name: 'Cell Biology · from 2 notes' });
  await quiz.getByRole('button', { name: 'I don’t know' }).click();
  await quiz.getByRole('button', { name: 'Next question' }).click();
  await quiz.getByRole('button', { name: 'I don’t know' }).click();
  await quiz.getByRole('button', { name: 'See results' }).click();
  await quiz.getByRole('button', { name: 'Ask why in Study AI' }).click();
  const panel = page.getByRole('complementary', { name: 'Study AI' });
  await expect(panel.getByText('0 of 2 right')).toBeVisible({ timeout: 15_000 });
  ai.reply('The enzymes of the Krebs cycle sit in the matrix, the space inside the inner membrane.');
  await panel.getByRole('textbox', { name: 'Ask Study AI' }).fill('Why does it run in the matrix?');
  await page.keyboard.press('Enter');

  const again = panel.getByRole('button', { name: 'Ask me again' });
  await again.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem')).toHaveText(['Where does the Krebs cycle run?', 'Why does a muscle cell have more cristae than a skin cell?']);
  await expect(page.getByRole('menuitem').first()).toBeFocused();
  await page.keyboard.press('Enter');
  const one = page.getByRole('dialog', { name: 'Cell Biology · one question' });
  await expect(one.getByText('Where does the Krebs cycle run?')).toBeVisible();
  const choice = await one.getByRole('radio', { name: /The matrix/ }).innerText();
  await page.keyboard.press(choice.trim()[0]!);
  await expect(one.getByText('Right', { exact: true })).toBeVisible();
  await one.getByRole('button', { name: 'See results' }).click();
  await one.getByRole('button', { name: 'Done' }).click();

  await expect(panel.getByText('1 of 1 right')).toBeVisible();
  await expect(panel.getByText('0 of 2 right')).toBeVisible();
});

test('the questions missed are each listed whole, clear of the next, though there are more than fit', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  const long = (n: number) => `Question ${n}: why does a cell that works hard for hours on end hold so many more mitochondria, each with more folds, than one that rests?`;
  const asked = [1, 2, 3, 4, 5, 6].map((n) => ({ ...QUESTIONS[0]!, question: long(n) }));
  await quizPresets(context, asked);
  const tab = await tabs.openApp('/decks/cells', { token: TOKEN });
  await tab.holds();
  await tab.write('createDocument', { id: 'cells', userId: 'alice', contentType: 'deck', title: 'Cell Biology' });
  for (const id of ['krebs', 'mito', 'etc']) await tab.write('createNote', 'alice', id, { title: id, content: `About ${id}.`, tags: [], topicId: 'cells' });
  const { page } = tab;
  await page.setViewportSize({ width: 1000, height: 560 });
  await page.getByRole('button', { name: 'Quiz me' }).click();
  const quiz = page.getByRole('dialog', { name: 'Cell Biology · from 3 notes' });
  for (const [i, { question }] of asked.entries()) {
    await expect(quiz.getByText(question)).toBeVisible();
    await quiz.getByRole('button', { name: 'I don’t know' }).click();
    await quiz.getByRole('button', { name: i < asked.length - 1 ? 'Next question' : 'See results' }).click();
  }
  await quiz.getByRole('button', { name: 'Ask why in Study AI' }).click();
  const panel = page.getByRole('complementary', { name: 'Study AI' });
  await expect(panel.getByText('0 of 6 right')).toBeVisible({ timeout: 15_000 });
  ai.reply('They need more ATP.');
  await panel.getByRole('textbox', { name: 'Ask Study AI' }).fill('Why?');
  await page.keyboard.press('Enter');

  await panel.getByRole('button', { name: 'Ask me again' }).click();

  await expect(page.getByRole('menuitem')).toHaveCount(6);
  const cut = await page.getByRole('menuitem').evaluateAll((items) =>
    items.filter((item) => item.firstElementChild!.getBoundingClientRect().height > item.getBoundingClientRect().height).map((item) => item.textContent),
  );
  expect(cut).toEqual([]);
  const last = page.getByRole('menuitem').last();
  await last.scrollIntoViewIfNeeded();
  await last.click();
  await expect(page.getByRole('dialog', { name: 'Cell Biology · one question' }).getByText(long(6))).toBeVisible();
});

test('a held Enter only answers, the next goes on, and Escape asks before the answers go', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  await fakeAiRoute(context, TOKEN);
  await quizPresets(context);
  const tab = await tabs.openApp('/decks/cells', { token: TOKEN });
  await tab.holds();
  await tab.write('createDocument', { id: 'cells', userId: 'alice', contentType: 'deck', title: 'Cell Biology' });
  await tab.write('createNote', 'alice', 'mito', { title: 'Mitochondria', content: 'Cristae fold the inner membrane.', tags: [], topicId: 'cells' });
  await tab.write('createNote', 'alice', 'krebs', { title: 'Krebs cycle', content: 'Runs in the matrix.', tags: [], topicId: 'cells' });
  await tab.write('createNote', 'alice', 'etc', { title: 'Electron transport chain', content: 'Sits on the cristae.', tags: [], topicId: null });
  const page = tab.page;
  await page.getByRole('button', { name: 'Quiz me' }).click();
  const quiz = page.getByRole('dialog', { name: 'Cell Biology · from 2 notes' });
  await expect(quiz.getByRole('radiogroup', { name: 'Choices' })).toBeFocused();
  await quiz.getByRole('radiogroup', { name: 'Questions' }).getByRole('radio', { name: 'Quick check' }).click();

  await quiz.getByRole('radiogroup', { name: 'Choices' }).getByRole('radio').first().focus();
  // Down again without coming up, as a held key repeats.
  for (let i = 0; i < 4; i++) await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(quiz.getByRole('button', { name: 'Next question' })).toBeFocused();
  await expect(quiz.getByText('Question 1 of 2')).toBeVisible();

  await page.keyboard.press('Enter');
  await expect(quiz.getByText('Question 2 of 2')).toBeVisible();
  await expect(quiz.getByText('Press 1–3 to choose')).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(page.getByRole('alertdialog', { name: 'End this quiz?' }).getByRole('button', { name: 'Keep going' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(quiz.getByRole('radiogroup', { name: 'Choices' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(quiz.getByText('Press 1–3 to choose')).toBeVisible();
  await page.keyboard.press('2');
  await page.keyboard.press('Enter');
  await expect(quiz.getByRole('heading', { name: /of 2 right/ })).toBeVisible();
});

test('a typed answer goes from question to results by the keyboard alone', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  await fakeAiRoute(context, TOKEN);
  await quizPresets(context);
  const tab = await tabs.openApp('/decks/cells', { token: TOKEN });
  await tab.holds();
  await tab.write('createDocument', { id: 'cells', userId: 'alice', contentType: 'deck', title: 'Cell Biology' });
  await tab.write('createNote', 'alice', 'mito', { title: 'Mitochondria', content: 'Cristae fold the inner membrane.', tags: [], topicId: 'cells' });
  await tab.write('createNote', 'alice', 'krebs', { title: 'Krebs cycle', content: 'Runs in the matrix.', tags: [], topicId: 'cells' });
  await tab.write('createNote', 'alice', 'etc', { title: 'Electron transport chain', content: 'Sits on the cristae.', tags: [], topicId: null });
  const page = tab.page;
  await page.getByRole('button', { name: 'Quiz me' }).click();
  const quiz = page.getByRole('dialog', { name: 'Cell Biology · from 2 notes' });
  await expect(quiz.getByText('Press 1–3 to choose')).toBeVisible();

  await page.keyboard.press('1');
  await page.keyboard.press('Enter');
  await expect(quiz.getByRole('textbox', { name: 'Your answer' })).toBeFocused();
  await page.keyboard.type('Muscles need more energy.');
  await page.keyboard.press('Control+Enter');
  await expect(quiz.getByText('Partly right')).toBeVisible();
  await page.waitForTimeout(100);
  await expect(quiz.getByRole('button', { name: 'See results' })).toBeFocused();

  await page.keyboard.press('Enter');

  await expect(quiz.getByRole('heading', { name: /of 2 right/ })).toBeVisible();
});

for (const opened of ['by the quiz', 'before the quiz'] as const) {
  test(`a question sent about a quiz before Study AI's panel, opened ${opened}, has loaded goes in the quiz's own thread`, async ({ api, context, tabs }) => {
    api.accept(TOKEN);
    const ai = await fakeAiRoute(context, TOKEN);
    await quizPresets(context);
    let load!: () => void;
    const loading = new Promise<void>((resolve) => (load = resolve));
    await context.route('**/assets/StudyAiPanel-*.js', async (route) => {
      await loading;
      await route.continue();
    });
    const tab = await tabs.openApp('/decks/cells', { token: TOKEN });
    await tab.holds();
    await tab.write('createDocument', { id: 'cells', userId: 'alice', contentType: 'deck', title: 'Cell Biology' });
    await tab.write('createNote', 'alice', 'mito', { title: 'Mitochondria', content: 'Cristae fold the inner membrane.', tags: [], topicId: 'cells' });
    await tab.write('createNote', 'alice', 'krebs', { title: 'Krebs cycle', content: 'Runs in the matrix.', tags: [], topicId: 'cells' });
    await tab.write('createNote', 'alice', 'etc', { title: 'Electron transport chain', content: 'Sits on the cristae.', tags: [], topicId: null });
    await expect(tab.page.getByRole('button', { name: 'Quiz me' })).toBeVisible();
    if (opened === 'before the quiz') await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
    await tab.page.getByRole('button', { name: 'Quiz me' }).click();
    const quiz = tab.page.getByRole('dialog', { name: 'Cell Biology · from 2 notes' });
    await quiz.getByRole('radio', { name: 'Quick check' }).click();
    await tab.page.keyboard.press('1');
    await quiz.getByRole('button', { name: 'Next question' }).click();
    await tab.page.keyboard.press('1');
    await quiz.getByRole('button', { name: 'See results' }).click();
    await quiz.getByRole('button', { name: 'Ask why in Study AI' }).click();
    const panel = tab.page.getByRole('complementary', { name: 'Study AI' });
    await expect(panel.getByRole('textbox', { name: 'Ask Study AI' })).toBeFocused();
    await tab.page.keyboard.type('Why the matrix?');
    await tab.page.keyboard.press('Enter');
    await expect(panel.getByText('Why the matrix?')).toBeVisible();
    ai.reply('Its enzymes sit there.');

    load();

    await expect(panel.getByRole('log')).toContainText('Its enzymes sit there.', { timeout: 15_000 });
    await expect(panel.getByText(/\d of 2 right/)).toBeVisible();
    expect(await tab.read('studyAiThreads', 'alice')).toHaveLength(1);
  });
}

test("a quiz on this page, asked for before Study AI's panel has loaded, is on the page open then", async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  await quizPresets(context);
  let load!: () => void;
  const loading = new Promise<void>((resolve) => (load = resolve));
  await context.route('**/assets/StudyAiPanel-*.js', async (route) => {
    await loading;
    await route.continue();
  });
  const tab = await tabs.openApp('/pages/week', { token: TOKEN });
  await tab.holds();
  await tab.write('createDocument', {
    id: 'week',
    userId: 'alice',
    contentType: 'page',
    title: 'Week 3',
    content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Uncoupling makes heat.' }] }] },
  });
  await expect(tab.page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Week 3');
  await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
  await tab.page.keyboard.type('Quiz me on this page');
  await tab.page.keyboard.press('Enter');
  await expect(tab.page.getByText('Quiz me on this page')).toBeVisible();
  await tab.page.getByRole('link', { name: /^All notes/ }).first().click();
  await expect.poll(() => tab.path()).toBe('/notes');
  ai.callTools([{ id: 'call_1', name: 'start_quiz', arguments: JSON.stringify({ topic: 'Week 3', total: 2 }) }]);
  ai.reply('Your quiz is open.');

  load();

  await expect(tab.page.getByRole('dialog', { name: 'Week 3 · from the page' })).toBeVisible({ timeout: 15_000 });
});
