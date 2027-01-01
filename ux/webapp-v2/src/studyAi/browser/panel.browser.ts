import type { BrowserContext, Page } from '@playwright/test';

import { expect, test, type AppTab } from '../../storage/browser/fixtures';
import { fakeAiRoute } from './fakeAiRoute';

const TOKEN = 'browser-token';

const panel = (page: Page) => page.getByRole('complementary', { name: 'Study AI' });
const box = (page: Page) => panel(page).getByRole('textbox', { name: 'Ask Study AI' });

async function askAll(tab: AppTab, ai: Awaited<ReturnType<typeof fakeAiRoute>>, questions: string[]) {
  for (const question of questions) {
    ai.reply(`About ${question}`);
    await panel(tab.page).getByRole('button', { name: 'Start a new thread' }).click();
    await box(tab.page).fill(question);
    await panel(tab.page).getByRole('button', { name: 'Send' }).click();
    await expect(panel(tab.page).getByRole('group', { name: 'Answer' })).toContainText(`About ${question}`);
  }
}

/** Keeps Study AI's agent, or its panel, from loading until the function returned is called. */
async function holdAgent(context: BrowserContext, code: 'session' | 'StudyAiPanel' = 'session') {
  let load!: () => void;
  const loading = new Promise<void>((resolve) => (load = resolve));
  await context.route(`**/assets/${code}-*.js`, async (route) => {
    const response = await route.fetch();
    await loading;
    await route.fulfill({ response });
  });
  return load;
}

test('what is typed as Study AI opens goes in its box, and is asked once Study AI has loaded', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  const load = await holdAgent(context);
  const tab = await tabs.openApp('/', { token: TOKEN });
  await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
  await expect(box(tab.page)).toBeFocused();
  ai.reply('More room.');

  await tab.page.keyboard.type('Now, why do cristae matter?');
  await tab.page.keyboard.press('Enter');

  await expect(panel(tab.page).getByRole('log')).toContainText('Now, why do cristae matter?');
  expect(ai.stream()).toHaveLength(0);
  load();
  await expect(panel(tab.page).getByRole('group', { name: 'Answer' })).toContainText('More room.');
  expect(await tab.path()).toBe('/');
});

test("a question sent before Study AI's panel has loaded shows at once, and is asked once it has", async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  const load = await holdAgent(context, 'StudyAiPanel');
  const tab = await tabs.openApp('/', { token: TOKEN });
  await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
  await expect(box(tab.page)).toBeFocused();
  ai.reply('More room.');

  await tab.page.keyboard.type('Now, why do cristae matter?');
  await tab.page.keyboard.press('Enter');
  await tab.page.keyboard.type('And then?');

  await expect(panel(tab.page).getByText('Now, why do cristae matter?')).toBeVisible();
  expect(ai.stream()).toHaveLength(0);
  load();
  await expect(panel(tab.page).getByRole('group', { name: 'Answer' })).toContainText('More room.');
  await expect(box(tab.page)).toHaveValue('And then?');
  expect(ai.stream()).toHaveLength(1);
});

test("Send pressed as Study AI's panel arrives, and let go once it has, asks the question", async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  const load = await holdAgent(context, 'StudyAiPanel');
  const tab = await tabs.openApp('/', { token: TOKEN });
  await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
  await tab.page.keyboard.type('Why do cristae matter?');
  ai.reply('More room.');
  await panel(tab.page).getByRole('button', { name: 'Send' }).hover();
  await tab.page.mouse.down();

  load();
  await expect(panel(tab.page).getByRole('button', { name: 'Start a new thread' })).toBeVisible({ timeout: 15_000 });
  await tab.page.mouse.up();

  await expect(panel(tab.page).getByRole('group', { name: 'Answer' })).toContainText('More room.', { timeout: 15_000 });
});

for (const [where, move, expected] of [
  ['before the text', ['Home'], 'The Moon phases'],
  ['over the words selected', ['Home', 'Shift+End'], 'The '],
] as const) {
  test(`letters typed ${where} go there though Study AI's panel loads meanwhile`, async ({ context, tabs }) => {
    const load = await holdAgent(context, 'StudyAiPanel');
    const tab = await tabs.openApp('/');
    await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
    await tab.page.keyboard.type('Moon phases');
    for (const key of move) await tab.page.keyboard.press(key);

    load();
    await expect(panel(tab.page).getByRole('button', { name: 'Start a new thread' })).toBeVisible({ timeout: 15_000 });
    await tab.page.keyboard.type('The ');

    await expect(box(tab.page)).toHaveValue(expected);
  });
}

test("a question sent before Study AI's panel has loaded is about the note open then, not one opened since", async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  const seed = await tabs.openApp('/', { token: TOKEN });
  await seed.holds();
  await seed.write('createNote', 'alice', 'one', { title: 'Cristae', content: 'Folds inside.', tags: [], topicId: null, isArchived: false });
  await seed.write('createNote', 'alice', 'two', { title: 'Ribosomes', content: 'They build proteins.', tags: [], topicId: null, isArchived: false });
  const load = await holdAgent(context, 'StudyAiPanel');
  const tab = await tabs.openApp('/notes/one', { token: TOKEN });
  await expect(tab.title).toHaveValue('Cristae');
  await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
  await tab.page.keyboard.type('What is this?');
  await tab.page.keyboard.press('Enter');
  await expect(panel(tab.page).getByText('What is this?')).toBeVisible();

  await tab.page.getByRole('link', { name: /^All notes/ }).first().click();
  await tab.page.getByRole('link', { name: 'Ribosomes' }).click();
  await expect(tab.title).toHaveValue('Ribosomes');
  ai.reply('Folds.');
  load();

  await expect(panel(tab.page).getByRole('group', { name: 'Answer' })).toContainText('Folds.');
  const sent = ai.stream()[0]!.body.messages.at(-1)!.content;
  expect(sent).toContain('[Cristae] (note, id: one)');
  expect(sent).not.toContain('Ribosomes');
});

test("a question sent and the next one typed are both in the box again when Study AI's panel could not load", async ({ context, tabs }) => {
  let fetches = 0;
  await context.route('**/assets/StudyAiPanel-*.js', async (route) => {
    fetches += 1;
    await sent;
    await route.abort();
  });
  let fail!: () => void;
  const sent = new Promise<void>((resolve) => (fail = resolve));
  const tab = await tabs.openApp('/');
  await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
  await expect(box(tab.page)).toBeFocused();
  await tab.page.keyboard.type('Why do cristae matter?');
  await tab.page.keyboard.press('Enter');
  await tab.page.keyboard.type('And then?');
  await expect.poll(() => fetches).toBeGreaterThan(0);
  fail();
  await expect(panel(tab.page).getByRole('alert')).toContainText('Study AI couldn’t load.');

  await context.unroute('**/assets/StudyAiPanel-*.js');
  await panel(tab.page).getByRole('button', { name: 'Close Study AI' }).click();
  await tab.page.getByRole('button', { name: 'Open Study AI' }).click();

  await expect(box(tab.page)).toHaveValue('Why do cristae matter?\n\nAnd then?');
});

for (const again of ['works', 'fails'] as const) {
  test(`a question from the search is kept when Study AI's panel failed to load after it was closed, and the next try ${again}`, async ({ api, context, tabs }) => {
    api.accept(TOKEN);
    const ai = await fakeAiRoute(context, TOKEN);
    let fail!: () => void;
    const closed = new Promise<void>((resolve) => (fail = resolve));
    let failed = 0;
    await context.route('**/assets/StudyAiPanel-*.js', async (route) => {
      await closed;
      await route.abort();
      failed += 1;
    });
    const tab = await tabs.openApp('/', { token: TOKEN });
    await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
    await panel(tab.page).waitFor();
    await tab.page.getByRole('button', { name: 'Close Study AI' }).click();
    fail();
    await expect.poll(() => failed).toBeGreaterThan(0);
    await tab.page.waitForTimeout(200);
    if (again === 'works') await context.unroute('**/assets/StudyAiPanel-*.js');
    ai.reply('More room.');

    await tab.page.getByRole('button', { name: /^Search/ }).first().click();
    await tab.page.keyboard.type('Why cristae');
    await tab.page.getByRole('option', { name: /^Ask Study AI about/ }).click();

    if (again === 'works') await expect(panel(tab.page).getByRole('group', { name: 'Answer' })).toContainText('More room.', { timeout: 15_000 });
    else {
      await expect(panel(tab.page).getByRole('alert')).toContainText('Study AI couldn’t load.');
      await expect(box(tab.page)).toHaveValue('Why cristae');
    }
  });
}

test('the offline panel opens at its top, however many threads it lists', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  const tab = await tabs.openApp('/', { token: TOKEN });
  await tab.page.setViewportSize({ width: 1280, height: 600 });
  await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
  await askAll(tab, ai, ['one', 'two', 'three', 'four', 'five']);
  await panel(tab.page).getByRole('button', { name: 'Start a new thread' }).click();

  await context.setOffline(true);

  await expect(panel(tab.page).getByRole('heading', { name: 'Study AI needs a connection' })).toBeInViewport({ ratio: 1 });
});

test('a long thread title and a long word in the open note stay inside the panel', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  const tab = await tabs.openApp('/', { token: TOKEN });
  await tab.holds();
  await tab.write('createNote', 'alice', 'long', { title: 'x'.repeat(100), content: 'Text.', tags: [], topicId: null, isArchived: false });
  const note = await tabs.openApp('/notes/long', { token: TOKEN });
  await note.page.getByRole('button', { name: 'Open Study AI' }).click();
  await expect(panel(note.page).getByText(/^Reading/)).toBeVisible();
  await askAll(note, ai, ['why the folds inside a mitochondrion matter to a cell']);

  const plus = await panel(note.page).getByRole('button', { name: 'Start a new thread' }).boundingBox();
  expect(plus!.width).toBe(plus!.height);
  const [scroll, client] = await panel(note.page)
    .locator('.study-ai-body')
    .evaluate((element) => [element.scrollWidth, element.clientWidth]);
  expect(scroll).toBe(client);
});

test('text selected in a note before Study AI opens can still be explained, with the cursor in the box', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  await fakeAiRoute(context, TOKEN);
  const tab = await tabs.openApp('/', { token: TOKEN });
  await tab.holds();
  await tab.write('createNote', 'alice', 'atp', { title: 'ATP', content: 'ATP synthase spins.', tags: [], topicId: null, isArchived: false });
  const note = await tabs.openApp('/notes/atp', { token: TOKEN });
  await note.editor.getByText('ATP synthase spins.').click({ clickCount: 3 });

  await note.page.getByRole('button', { name: 'Open Study AI' }).click();

  await expect(box(note.page)).toBeFocused();
  await expect(panel(note.page).getByRole('button', { name: 'Explain the selection' })).toBeVisible();
});

test('a question asked before Study AI has loaded is about the note open then, not one opened since', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  const seed = await tabs.openApp('/', { token: TOKEN });
  await seed.holds();
  await seed.write('createNote', 'alice', 'one', { title: 'Cristae', content: 'Folds inside. See [[two|Ribosomes]].', tags: [], topicId: null, isArchived: false });
  await seed.write('createNote', 'alice', 'two', { title: 'Ribosomes', content: 'They build proteins.', tags: [], topicId: null, isArchived: false });
  const load = await holdAgent(context);
  const tab = await tabs.openApp('/notes/one', { token: TOKEN });
  await expect(tab.title).toHaveValue('Cristae');
  await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
  await box(tab.page).fill('What is this?');
  await box(tab.page).press('Enter');
  await expect(panel(tab.page).getByRole('log')).toContainText('What is this?');

  await tab.page.getByRole('link', { name: /^All notes/ }).first().click();
  await expect(tab.title).toHaveCount(0);
  ai.reply('Folds.');
  load();

  await expect(panel(tab.page).getByRole('group', { name: 'Answer' })).toContainText('Folds.');
  expect(ai.stream()[0]!.body.messages.at(-1)!.content).toContain('[Cristae] (note, id: one)');
});

test('a question asked before Study AI loaded can be asked again when the connection had dropped by then', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  const seed = await tabs.openApp('/', { token: TOKEN });
  await seed.page.getByRole('button', { name: 'Open Study AI' }).click();
  await askAll(seed, ai, ['ATP']);
  const load = await holdAgent(context);
  const tab = await tabs.openApp('/', { token: TOKEN });
  const connection = (online: boolean) =>
    tab.page.evaluate((online) => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online });
      window.dispatchEvent(new Event(online ? 'online' : 'offline'));
    }, online);
  await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
  await panel(tab.page).getByRole('button', { name: 'New thread', exact: true }).click();
  await tab.page.getByRole('menuitem', { name: /^ATP/ }).click();
  await box(tab.page).fill('Why do cristae matter?');
  await box(tab.page).press('Enter');
  await expect(panel(tab.page).getByRole('status')).toContainText('Thinking');
  await connection(false);
  await expect(panel(tab.page).getByRole('heading', { name: 'Study AI needs a connection' })).toBeVisible();

  load();
  await expect(panel(tab.page).getByRole('status')).toHaveCount(0, { timeout: 15_000 });
  await expect(panel(tab.page).getByRole('log')).toContainText('About ATP');
  await expect(panel(tab.page).getByRole('log')).toContainText('Why do cristae matter?');
  await connection(true);
  ai.reply('More room.');
  await panel(tab.page).getByRole('button', { name: 'Try again' }).click({ timeout: 15_000 });

  await expect(panel(tab.page).getByRole('log')).toContainText('More room.');
  await expect(panel(tab.page).getByRole('log').getByText('Why do cristae matter?')).toHaveCount(1);
});

test('New thread shows in full, and its menu of earlier threads opens over Study AI, not the screen beside it', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  const { page, ...tab } = await tabs.openApp('/', { token: TOKEN });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('button', { name: 'Open Study AI' }).click();
  await askAll({ page, ...tab }, ai, ['Why does the inner membrane fold into cristae, and what would change if it did not?']);
  await panel(page).getByRole('button', { name: 'Start a new thread' }).click();

  for (const width of [1280, 800]) {
    await page.setViewportSize({ width, height: 800 });
    const threads = panel(page).getByRole('button', { name: 'New thread', exact: true });
    expect(await threads.evaluate((button) => [...button.children].every((part) => part.scrollWidth <= part.clientWidth)), `New thread is whole at ${width} px`).toBe(true);
    await threads.click();

    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    const [over, under] = [(await menu.boundingBox())!, (await panel(page).boundingBox())!];
    expect(over.x, `${width} px`).toBeGreaterThanOrEqual(under.x);
    expect(over.x + over.width, `${width} px`).toBeLessThanOrEqual(width);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
  }
});
