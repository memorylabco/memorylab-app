import type { BrowserContext, Page, TestInfo } from '@playwright/test';

import { expect, test, type AppTab } from '../../storage/browser/fixtures';
import { fakeAiRoute } from './fakeAiRoute';

const TOKEN = 'browser-token';
const API = 'http://localhost:7072/api';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST',
  'Access-Control-Allow-Headers': 'content-type, x-user-auth',
};

const panel = (page: Page) => page.getByRole('complementary', { name: 'Study AI' });

type Outcome = 'fails' | void;

/** The completion endpoint's capture-suggest and insight-extraction presets; registered after `fakeAiRoute`, so it comes first. Each waits for its own promise, which may say it fails. */
async function notePresets(context: BrowserContext, { drafted, found }: { drafted?: Promise<Outcome>; found?: Promise<Outcome> } = {}) {
  await context.route(`${API}/ai/completion`, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if ((await request.headerValue('x-user-auth')) !== TOKEN) return route.fulfill({ status: 401, headers: cors });
    const body = request.postDataJSON() as { preset?: string; capture?: { kind?: string }; messages?: unknown[] };
    let text: unknown = null;
    if (body.preset === 'capture-suggest' && body.capture?.kind === 'flashcard') {
      if ((await drafted) === 'fails') return route.fulfill({ status: 500, headers: cors, body: 'No draft' });
      text = {
        flashcard: { front: 'Why do more cristae make more ATP?', back: 'More membrane holds more chains.', hint: '' },
        cloze: null,
        deckId: 'cells',
        tags: [],
      };
    } else if (body.preset === 'insight-extraction' && body.messages?.length) {
      if ((await found) === 'fails') return route.fulfill({ status: 500, headers: cors, body: 'No key terms' });
      text = {
        insights: [
          { title: 'Proton gradient', content: 'More protons outside the inner membrane than in.' },
          { title: 'Chemiosmosis', content: 'Making ATP from protons flowing back.' },
          { title: 'ATP synthase', content: 'The enzyme protons flow back through.' },
          { title: 'Inner membrane', content: 'What the protons are pumped across.' },
        ],
      };
    }
    if (!text) return route.fulfill({ status: 500, headers: cors, body: 'Not a note preset' });
    return route.fulfill({ status: 200, headers: { ...cors, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: JSON.stringify(text) }) });
  });
}

async function bothSchemes(page: Page, testInfo: TestInfo, name: string) {
  await panel(page).screenshot({ path: testInfo.outputPath(`${name}.png`) });
  await page.emulateMedia({ colorScheme: 'dark' });
  await panel(page).screenshot({ path: testInfo.outputPath(`${name}-dark.png`) });
  await page.emulateMedia({ colorScheme: 'light' });
}

async function cellBiology(tab: AppTab) {
  await tab.write('createDocument', { id: 'cells', userId: 'alice', contentType: 'deck', title: 'Cell Biology' });
  await tab.write('createNote', 'alice', 'etc', { title: 'Electron transport chain', content: 'Pumps protons across.', tags: [], topicId: 'cells' });
  await tab.write('createNote', 'alice', 'mito', {
    title: 'Mitochondria — structure',
    content: 'ATP synthase lets protons flow back and uses that flow to make ATP.',
    tags: [],
    topicId: 'cells',
  });
}

test('makes a flashcard of an answer as a new note in the deck the AI suggests, in this browser', async ({ api, context, tabs }, testInfo) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  await notePresets(context);
  const tab = await tabs.openApp('/notes/mito', { token: TOKEN });
  await tab.holds();
  await cellBiology(tab);
  await expect(tab.editor).toContainText('uses that flow');

  await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
  const box = panel(tab.page).getByRole('textbox', { name: 'Ask Study AI' });
  await expect(box).toBeEnabled({ timeout: 15_000 });
  ai.callTools([{ id: 'call_1', name: 'get_notes_by_id', arguments: '{"noteId":"etc"}' }]);
  ai.reply('Yes. More inner membrane holds more **electron transport chains** to pump protons.');
  await box.fill('Why do cristae matter?');
  await panel(tab.page).getByRole('button', { name: 'Send' }).click();
  const answer = panel(tab.page).getByRole('group', { name: 'Answer' });
  await expect(answer.getByRole('link', { name: 'Electron transport chain' })).toBeVisible();

  await answer.getByRole('button', { name: 'Make a flashcard' }).click();
  const draft = panel(tab.page).getByRole('group', { name: 'New flashcard' });
  await expect(draft.getByRole('textbox', { name: 'Front' })).toHaveValue('Why do more cristae make more ATP?');
  await bothSchemes(tab.page, testInfo, 'answer-flashcard-draft');
  await draft.getByRole('button', { name: 'Save flashcard' }).click();

  await expect(panel(tab.page).getByRole('group', { name: '1 change applied' })).toContainText('in Cell Biology');
  await bothSchemes(tab.page, testInfo, 'answer-flashcard-saved');
  const made = (await tab.read('allNotes', 'alice')).filter((note) => note.flashcard);
  expect(made).toEqual([
    expect.objectContaining({
      topicId: 'cells',
      flashcard: { front: 'Why do more cristae make more ATP?', back: 'More membrane holds more chains.', hint: '' },
    }),
  ]);
});

test("offers an explanation's key terms as flashcards to draft, in this browser", async ({ api, context, tabs }, testInfo) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  await notePresets(context);
  const tab = await tabs.openApp('/notes/mito', { token: TOKEN });
  await tab.holds();
  await cellBiology(tab);
  await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
  await expect(panel(tab.page).getByRole('textbox', { name: 'Ask Study AI' })).toBeEnabled({ timeout: 15_000 });

  await tab.editor.getByText(/uses that flow/).click({ clickCount: 3 });
  ai.reply('The chain pumps protons out, so far more sit outside the inner membrane. They flow back through ATP synthase, which turns and joins ADP and phosphate into ATP.');
  await panel(tab.page).getByRole('button', { name: 'Explain the selection' }).click();
  const explanation = panel(tab.page).getByRole('group', { name: 'Explanation' });
  const terms = explanation.getByRole('group', { name: 'Key terms' });
  await terms.getByRole('button', { name: '+ Proton gradient' }).click();
  await panel(tab.page).getByRole('group', { name: 'New flashcard' }).getByRole('button', { name: 'Save flashcard' }).click();

  await expect(terms.getByRole('button', { name: '✓ Proton gradient' })).toBeDisabled();
  await bothSchemes(tab.page, testInfo, 'explanation-key-terms');
});

/** Asks a question whose answer is longer than the panel. */
async function longAnswer(tab: AppTab, ai: Awaited<ReturnType<typeof fakeAiRoute>>) {
  await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
  const box = panel(tab.page).getByRole('textbox', { name: 'Ask Study AI' });
  await expect(box).toBeEnabled({ timeout: 15_000 });
  ai.reply(Array.from({ length: 20 }, (_, i) => `Paragraph ${i + 1}.`).join('\n\n'));
  await box.fill('Why do cristae matter?');
  await panel(tab.page).getByRole('button', { name: 'Send' }).click();
  return panel(tab.page).getByRole('group', { name: 'Answer' });
}

test('a press aimed at Save flashcard saves it, though the app syncs before the press', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  await notePresets(context);
  const tab = await tabs.openApp('/notes/mito', { token: TOKEN });
  await tab.holds();
  await cellBiology(tab);
  const answer = await longAnswer(tab, ai);
  await answer.getByRole('button', { name: 'Make a flashcard' }).click();
  const save = panel(tab.page).getByRole('button', { name: 'Save flashcard' });
  await expect(save).toBeEnabled();
  // Just in view, a little short of the panel's end.
  const at = await save.evaluate((button) => {
    button.scrollIntoView({ block: 'end' });
    const { x, y, width, height } = button.getBoundingClientRect();
    return { x: x + width / 2, y: y + height / 2 };
  });
  await tab.page.mouse.move(at.x, at.y);

  const [thread] = await tab.read('studyAiThreads', 'alice');
  await tab.write('updateDocument', 'alice', thread!.id, { name: 'Named on the phone' });
  await expect(panel(tab.page).getByRole('button', { name: 'Named on the phone' })).toBeVisible();
  await tab.page.mouse.down();
  await tab.page.mouse.up();

  await expect(panel(tab.page).getByRole('group', { name: '1 change applied' })).toBeVisible();
});

/** Presses what is at a point in the first frame that shows a flashcard's draft. */
const pressAsDraftComes = (page: Page, at: { x: number; y: number }) =>
  page.evaluate(
    ({ x, y }) =>
      new Promise<void>((resolve) => {
        const look = () => {
          if (![...document.querySelectorAll('.study-ai textarea')].some((field) => (field as HTMLTextAreaElement).value.startsWith('Why do more'))) return requestAnimationFrame(look);
          (document.elementFromPoint(x, y) as HTMLElement).click();
          resolve();
        };
        look();
      }),
    at,
  );

test('one press of Save flashcard as its draft comes saves it', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  let draft!: () => void;
  await notePresets(context, { drafted: new Promise((resolve) => (draft = resolve)) });
  const tab = await tabs.openApp('/notes/mito', { token: TOKEN });
  await tab.holds();
  await cellBiology(tab);
  const answer = await longAnswer(tab, ai);
  await answer.getByRole('button', { name: 'Make a flashcard' }).click();
  const { x, y, width, height } = (await panel(tab.page).getByRole('button', { name: 'Save flashcard' }).boundingBox())!;
  const pressed = pressAsDraftComes(tab.page, { x: x + width / 2, y: y + height / 2 });
  // A model takes longer than a double click.
  await tab.page.waitForTimeout(700);

  draft();
  await pressed;

  await expect(panel(tab.page).getByRole('group', { name: '1 change applied' })).toBeVisible();
});

test('a second press where Make a flashcard was saves no draft unseen', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  await notePresets(context);
  const tab = await tabs.openApp('/notes/mito', { token: TOKEN });
  await tab.holds();
  await cellBiology(tab);
  const answer = await longAnswer(tab, ai);
  const { x, y, width, height } = (await answer.getByRole('button', { name: 'Make a flashcard' }).boundingBox())!;
  const at = { x: x + width / 2, y: y + height / 2 };
  const pressedAgain = pressAsDraftComes(tab.page, at);
  await tab.page.mouse.click(at.x, at.y);
  await pressedAgain;

  await expect(panel(tab.page).getByRole('button', { name: 'Save flashcard' })).toBeEnabled();
  expect((await tab.read('allNotes', 'alice')).filter((note) => note.flashcard)).toEqual([]);
});

/** How far down the window each button is that the panel shows now. */
const placesOf = (page: Page) =>
  panel(page)
    .locator('.study-ai-answer-block')
    .evaluate((answer) => Object.fromEntries([...answer.querySelectorAll('button')].map((button) => [button.textContent || button.ariaLabel, button.getBoundingClientRect().top])));

for (const outcome of ['comes', 'fails'] as const) {
  test(`no button under an answer moves as its flashcard's draft ${outcome}`, async ({ api, context, tabs }) => {
    api.accept(TOKEN);
    const ai = await fakeAiRoute(context, TOKEN);
    let draft!: (outcome: Outcome) => void;
    await notePresets(context, { drafted: new Promise((resolve) => (draft = resolve)) });
    const tab = await tabs.openApp('/notes/mito', { token: TOKEN });
    await tab.holds();
    await cellBiology(tab);
    await tab.write('updateDocument', 'alice', 'cells', { title: 'Introduction to the electron transport chain and regulation of oxidative phosphorylation in the inner membrane' });
    const answer = await longAnswer(tab, ai);
    await answer.getByRole('button', { name: 'Make a flashcard' }).click();
    await expect(panel(tab.page).getByText('Drafting a flashcard…')).toBeInViewport({ ratio: 1 });
    const { 'Save flashcard': save, ...others } = await placesOf(tab.page);

    draft(outcome === 'fails' ? 'fails' : undefined);

    const name = outcome === 'fails' ? 'Try again' : 'Save flashcard';
    const next = panel(tab.page).getByRole('button', { name });
    await expect(next).toBeEnabled();
    expect(await placesOf(tab.page)).toEqual({ ...others, [name]: save });
    await expect(next).toBeInViewport({ ratio: 1 });
  });
}

// The panel scrolls in the first, and holds everything in the second.
for (const height of [720, 1300]) {
  for (const { outcome, noteOpen } of [{ outcome: 'come' }, { outcome: 'fail' }, { outcome: 'come', noteOpen: true }] as { outcome: 'come' | 'fail'; noteOpen?: boolean }[]) {
    test(`no button under an explanation moves as its key terms ${outcome}${noteOpen ? ' with a note open to check' : ''}, in a window ${height} px high`, async ({ api, context, tabs }) => {
      api.accept(TOKEN);
      const ai = await fakeAiRoute(context, TOKEN);
      let find!: (outcome: Outcome) => void;
      await notePresets(context, { found: new Promise((resolve) => (find = resolve)) });
      const tab = await tabs.openApp('/notes/mito', { token: TOKEN });
      await tab.page.setViewportSize({ width: 1280, height });
      await tab.holds();
      await cellBiology(tab);
      await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
      await expect(panel(tab.page).getByRole('textbox', { name: 'Ask Study AI' })).toBeEnabled({ timeout: 15_000 });
      await tab.editor.getByText(/uses that flow/).click({ clickCount: 3 });
      ai.reply('They flow back through ATP synthase, which turns and joins ADP and phosphate into ATP.');
      await panel(tab.page).getByRole('button', { name: 'Explain the selection' }).click();
      await expect(panel(tab.page).getByRole('button', { name: 'Quiz me on this' })).toBeInViewport({ ratio: 1 });
      if (noteOpen) {
        await panel(tab.page).getByRole('button', { name: 'Save as note' }).click();
        await panel(tab.page).getByRole('button', { name: 'Save note' }).scrollIntoViewIfNeeded();
      }
      const before = await placesOf(tab.page);

      find(outcome === 'fail' ? 'fails' : undefined);

      const end = outcome === 'fail' ? panel(tab.page).getByText('No key terms found.') : panel(tab.page).getByRole('button', { name: '+ Proton gradient' });
      await expect(end).toBeVisible();
      expect(await placesOf(tab.page)).toMatchObject(before);
      if (!noteOpen) await expect(end).toBeInViewport({ ratio: 1 });
    });
  }
}

test('a drafted flashcard leaves a reader who has scrolled up where they are', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  let draft!: () => void;
  await notePresets(context, { drafted: new Promise((resolve) => (draft = resolve)) });
  const tab = await tabs.openApp('/notes/mito', { token: TOKEN });
  await tab.holds();
  await cellBiology(tab);
  const answer = await longAnswer(tab, ai);
  await answer.getByRole('button', { name: 'Make a flashcard' }).click();
  await expect(panel(tab.page).getByText('Drafting a flashcard…')).toBeInViewport();
  const first = answer.getByText('Paragraph 1.', { exact: true });
  await first.hover();
  const before = await first.boundingBox();

  draft();

  await expect(panel(tab.page).getByRole('button', { name: 'Save flashcard' })).toBeEnabled();
  expect(await first.boundingBox()).toEqual(before);
});

test('chips for notes with long titles hold their whole title, inside the panel and clear of the text around them', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  const tab = await tabs.openApp('/', { token: TOKEN });
  await tab.holds();
  const titles = ['Introduction to the electron transport chain and regulation of oxidative phosphorylation in the inner membrane', 'x'.repeat(120)];
  for (const [i, title] of titles.entries()) {
    await tab.write('createNote', 'alice', `long${i}`, { title, content: 'Text.', tags: [], topicId: null, isArchived: false });
  }
  await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
  const box = panel(tab.page).getByRole('textbox', { name: 'Ask Study AI' });
  await expect(box).toBeEnabled({ timeout: 15_000 });
  ai.callTools([{ id: 'call_1', name: 'search_notes', arguments: '{}' }]);
  ai.reply('It pumps protons.');
  await box.fill('What do my notes say?');
  await panel(tab.page).getByRole('button', { name: 'Send' }).click();
  const answer = panel(tab.page).getByRole('group', { name: 'Answer' });
  await expect(answer.getByRole('link')).toHaveCount(2, { timeout: 15_000 });

  const layout = await answer.evaluate((element) => {
    const box = (target: Element | Range) => target.getBoundingClientRect();
    const chips = [...element.querySelectorAll('a')].map((chip) => {
      const text = document.createRange();
      text.selectNodeContents(chip);
      return { chip: box(chip), text: box(text) };
    });
    return { panel: box(element.closest('aside')!), hint: box(element.querySelector('p.study-ai-hint')!), actions: box(element.querySelector('.study-ai-actions')!), chips };
  });
  for (const { chip, text } of layout.chips) {
    expect(text.top).toBeGreaterThanOrEqual(chip.top);
    expect(text.bottom).toBeLessThanOrEqual(chip.bottom);
    expect(text.right).toBeLessThanOrEqual(chip.right);
    expect(chip.right).toBeLessThanOrEqual(layout.panel.right);
    expect(chip.top).toBeGreaterThanOrEqual(layout.hint.bottom);
    expect(chip.bottom).toBeLessThanOrEqual(layout.actions.top);
  }
  expect(layout.chips[1]!.chip.top).toBeGreaterThanOrEqual(layout.chips[0]!.chip.bottom);
});
