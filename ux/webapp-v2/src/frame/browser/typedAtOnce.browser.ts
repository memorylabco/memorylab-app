import type { BrowserContext, Locator, Page } from '@playwright/test';

import { expect, test, type AppTab, type Tabs } from '../../storage/browser/fixtures';
import { fakeAiRoute } from '../../studyAi/browser/fakeAiRoute';

const TOKEN = 'browser-token';
const API = 'http://localhost:7072/api';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST',
  'Access-Control-Allow-Headers': 'content-type, x-user-auth',
};

const option = (text: string, correct: boolean) => ({ text, correct, noteId: 'mito', why: '' });
const question = (kind: string, asked: string) => ({
  kind,
  question: asked,
  topic: 'cristae',
  sourceId: 'mito',
  answer: 'More inner membrane.',
  explanation: 'more membrane holds more chains.',
  options: [option('More membrane', true), option('More room', false), option('More protons', false)],
  card: { front: asked, back: 'More inner membrane.' },
});

const PRESETS: Record<string, unknown> = {
  'quiz-questions': { questions: [question('fact', 'What do cristae hold?'), question('reason', 'Why do cristae fold?')] },
  'insight-extraction': { insights: [{ title: 'Proton gradient', content: 'Built across the membrane.' }] },
};

/** The completion endpoint's presets that write a quiz and draft notes; registered after `fakeAiRoute`, so it comes first. */
async function presets(context: BrowserContext) {
  await context.route(`${API}/ai/completion`, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if ((await request.headerValue('x-user-auth')) !== TOKEN) return route.fulfill({ status: 401, headers: cors });
    const answer = PRESETS[request.postDataJSON().preset ?? ''];
    if (!answer) return route.fulfill({ status: 500, headers: cors, body: 'No such preset' });
    return route.fulfill({ status: 200, headers: cors, json: { text: JSON.stringify(answer) } });
  });
}

type Frames = { holdFrames(): void; drawFrames(): void };

// Whatever waits for the next frame then comes after the letters typed before it, as on a computer slow to draw.
function holdableFrames() {
  const [request, cancel] = [window.requestAnimationFrame.bind(window), window.cancelAnimationFrame.bind(window)];
  const held = new Map<number, FrameRequestCallback>();
  let holding = false;
  let next = -1;
  window.requestAnimationFrame = (callback) => {
    if (!holding) return request(callback);
    held.set(next, callback);
    return next--;
  };
  window.cancelAnimationFrame = (id) => void (held.delete(id) || cancel(id));
  Object.assign(window, {
    holdFrames: () => (holding = true),
    drawFrames: () => {
      holding = false;
      for (const callback of held.values()) request(callback);
      held.clear();
    },
  } satisfies Frames);
}

const frames = (page: Page, run: keyof Frames) => page.evaluate((run) => (window as unknown as Frames)[run](), run);

/** Waits for what is left to later frames and timers, such as a popup that takes the focus once it is drawn. */
const settle = (page: Page) =>
  page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 50)))));

// Pressed from the page, as a click of Playwright's waits for what it opens.
const press = (target: Locator) => target.evaluate((element: HTMLElement) => element.click());

const main = ({ page }: AppTab) => page.getByRole('main');
const sidebar = ({ page }: AppTab) => page.getByRole('navigation', { name: 'Main' });
const studyAi = ({ page }: AppTab) => page.getByRole('complementary', { name: 'Study AI' });
const field = ({ page }: AppTab, name: string) => page.getByRole('textbox', { name, exact: true });
const finder = ({ page }: AppTab, name: string) => page.getByRole('combobox', { name });
const button = ({ page }: AppTab, name: string) => page.getByRole('button', { name, exact: true });

type Ai = Awaited<ReturnType<typeof fakeAiRoute>>;

type Opener = {
  path?: string;
  /** Opens as an account with no notes that has still to finish onboarding. */
  onboarding?: boolean;
  /** Holds back something `open` needs until the function returned is called, after the first letters. */
  hold?: (context: BrowserContext) => Promise<(tab: AppTab) => Promise<unknown>>;
  /** Reaches what opens the place. */
  reach?: (tab: AppTab, ai: Ai) => Promise<unknown>;
  open: (tab: AppTab) => Promise<unknown>;
  into: (tab: AppTab) => Locator;
};

const ask = async (tab: AppTab, ai: Ai) => {
  ai.reply('Folds make room.');
  await button(tab, 'Open Study AI').click();
  await field(tab, 'Ask Study AI').fill('Why cristae?');
  await field(tab, 'Ask Study AI').press('Enter');
  await expect(studyAi(tab).getByRole('group', { name: 'Answer' })).toContainText('Folds make room.');
};

const shortcut = async (tab: AppTab, key: string) => {
  const title = await button(tab, 'Hide sidebar').getAttribute('title');
  await tab.page.keyboard.press(`${title?.includes('⌘') ? 'Meta' : 'Control'}+${key}`);
};

const selectNote = async (tab: AppTab) => {
  await tab.page.getByRole('checkbox', { name: 'Select Mitochondria' }).check();
  // A press from the page does nothing on a button still disabled, where a click of Playwright's would wait.
  for (const name of ['Move to deck', 'Add tag']) await expect(button(tab, name)).toBeEnabled();
};

async function holdStudyAi(context: BrowserContext) {
  let load!: () => void;
  const loading = new Promise<void>((resolve) => (load = resolve));
  await context.route('**/assets/StudyAiPanel-*.js', async (route) => {
    await loading;
    await route.continue();
  });
  return async (tab: AppTab) => {
    load();
    await expect(button(tab, 'Start a new thread')).toBeVisible({ timeout: 15_000 });
  };
}

const openers: Record<string, Opener> = {
  'a new note, with N': { open: (tab) => tab.page.keyboard.press('n'), into: (tab) => tab.title },
  'a new note, from the sidebar': { open: (tab) => press(sidebar(tab).getByRole('link', { name: 'New note' })), into: (tab) => tab.title },
  'a new note, from a deck': {
    path: '/decks/cells',
    open: (tab) => press(main(tab).getByRole('link', { name: 'Note', exact: true })),
    into: (tab) => tab.title,
  },
  'a new note, from the sidebar over a narrow window': {
    path: '/connections',
    reach: async (tab) => {
      await tab.page.setViewportSize({ width: 900, height: 800 });
      await button(tab, 'Open Study AI').click();
      await button(tab, 'Show sidebar').click();
    },
    open: (tab) => press(tab.page.getByRole('dialog', { name: 'Sidebar' }).getByRole('link', { name: 'New note' })),
    into: (tab) => tab.title,
  },
  'a note not written yet, from the graph': {
    path: '/connections',
    reach: async (tab) => {
      await press(tab.page.getByRole('list', { name: 'Notes in the graph' }).getByRole('button', { name: 'ATP synthase (not written yet)' }));
      await expect(button(tab, 'Write it')).toBeVisible();
    },
    open: async (tab) => {
      await press(button(tab, 'Write it'));
      await expect(tab.title).toHaveValue('ATP synthase');
    },
    into: (tab) => tab.editor,
  },
  'a new page, from the sidebar': { open: (tab) => press(button(tab, 'New page')), into: (tab) => field(tab, 'Page title') },
  'a new page, from another new page': {
    path: '/pages/new',
    open: (tab) => press(button(tab, 'New page')),
    into: (tab) => field(tab, 'Page title'),
  },
  'a sub-page, from its button': {
    path: '/pages/week',
    open: (tab) => press(main(tab).getByRole('link', { name: 'Sub-page' })),
    into: (tab) => field(tab, 'Page title'),
  },
  'a sub-page, from the page options': {
    path: '/pages/week',
    reach: (tab) => button(tab, 'Page options').click(),
    open: (tab) => press(tab.page.getByRole('menuitem', { name: 'Add sub-page' })),
    into: (tab) => field(tab, 'Page title'),
  },
  'a new deck': { open: (tab) => press(button(tab, 'New deck')), into: (tab) => field(tab, 'Name') },
  'a new topic, for a new deck': {
    reach: async (tab) => {
      await button(tab, 'New deck').click();
      await tab.page.getByRole('combobox', { name: 'Topic' }).click();
      await expect(tab.page.getByRole('option', { name: 'No topic' })).toBeFocused();
      await tab.page.keyboard.press('End');
      await expect(tab.page.getByRole('option', { name: 'New topic' })).toBeFocused();
    },
    open: (tab) => tab.page.keyboard.press('Enter'),
    into: (tab) => field(tab, 'New topic name'),
  },
  "a deck's name": {
    path: '/decks/cells',
    reach: (tab) => button(tab, 'Deck options').click(),
    open: (tab) => press(button(tab, 'Rename')),
    into: (tab) => field(tab, 'Deck name'),
  },
  "a deck's new topic": {
    path: '/decks/cells',
    reach: (tab) => button(tab, 'Deck options').click(),
    open: (tab) => press(tab.page.getByRole('button', { name: /^Move to topic/ })),
    into: (tab) => field(tab, 'Or a new topic'),
  },
  'search, with its shortcut': { open: (tab) => shortcut(tab, 'k'), into: (tab) => finder(tab, 'Search notes, decks and pages') },
  'search, from the sidebar': {
    open: (tab) => press(sidebar(tab).getByRole('button', { name: 'Search' })),
    into: (tab) => finder(tab, 'Search notes, decks and pages'),
  },
  'the tags, to find one': { path: '/notes', open: (tab) => press(button(tab, 'Manage tags')), into: (tab) => tab.page.getByRole('searchbox', { name: 'Find a tag' }) },
  "a tag's name": {
    path: '/notes',
    reach: (tab) => button(tab, 'Manage tags').click(),
    open: (tab) => press(button(tab, 'Rename tag exam')),
    into: (tab) => field(tab, 'Rename #exam'),
  },
  'the tag filter': { path: '/notes', open: (tab) => press(button(tab, 'Filter by tag')), into: (tab) => finder(tab, 'Find a tag') },
  'a deck for the notes selected': {
    path: '/notes',
    reach: selectNote,
    open: (tab) => press(button(tab, 'Move to deck')),
    into: (tab) => finder(tab, 'Find a deck'),
  },
  'a tag for the notes selected': { path: '/notes', reach: selectNote, open: (tab) => press(button(tab, 'Add tag')), into: (tab) => finder(tab, 'Tag') },
  "a note's deck": { path: '/notes/mito', open: (tab) => press(tab.page.getByRole('button', { name: /^Deck: / })), into: (tab) => finder(tab, 'Find a deck') },
  "a note's tag": { path: '/notes/mito', open: (tab) => press(button(tab, 'Add tag')), into: (tab) => finder(tab, 'Tag') },
  'a note to connect': { path: '/notes/mito', open: (tab) => press(button(tab, 'Connect a note')), into: (tab) => finder(tab, 'Find a note') },
  'a flashcard': { path: '/notes/mito', open: (tab) => press(button(tab, 'Add flashcard')), into: (tab) => field(tab, 'Front') },
  'a cloze': { path: '/notes/mito', open: (tab) => press(button(tab, 'Add cloze')), into: (tab) => field(tab, 'Cloze text') },
  'a card already on the note': { path: '/notes/krebs', open: (tab) => press(button(tab, 'Edit flashcard')), into: (tab) => field(tab, 'Front') },
  'a link to a note, from the toolbar': { path: '/notes/mito', open: (tab) => press(button(tab, 'Link a note')), into: (tab) => tab.editor },
  'a list, from the toolbar': { path: '/notes/mito', open: (tab) => press(button(tab, 'Bulleted list')), into: (tab) => tab.editor },
  "a page's heading, from the toolbar": { path: '/pages/week', open: (tab) => press(button(tab, 'Heading')), into: (tab) => field(tab, 'Page') },
  'the AI prompt, with its shortcut': {
    path: '/notes/mito',
    reach: (tab) => tab.editor.getByText('Cristae fold.').click({ clickCount: 3 }),
    open: (tab) => shortcut(tab, 'j'),
    into: (tab) => field(tab, 'Ask AI to change the selection'),
  },
  'the AI prompt, from the toolbar': {
    path: '/notes/mito',
    reach: (tab) => tab.editor.getByText('Cristae fold.').click({ clickCount: 3 }),
    open: (tab) => press(button(tab, 'Ask AI')),
    into: (tab) => field(tab, 'Ask AI to change the selection'),
  },
  'the note again, leaving the AI prompt': {
    path: '/notes/mito',
    reach: async (tab) => {
      await tab.editor.getByText('Cristae fold.').click({ clickCount: 3 });
      await button(tab, 'Ask AI').click();
    },
    open: (tab) => tab.page.keyboard.press('Escape'),
    into: (tab) => tab.editor,
  },
  'a draft from a page': {
    path: '/pages/week',
    reach: (tab) => button(tab, 'Extract from the whole page').click(),
    open: (tab) => press(tab.page.getByRole('article', { name: 'Proton gradient' }).getByRole('button', { name: 'Edit' })),
    into: (tab) => field(tab, 'Title'),
  },
  'Study AI, before its code is fetched': {
    hold: holdStudyAi,
    open: (tab) => press(button(tab, 'Open Study AI')),
    into: (tab) => field(tab, 'Ask Study AI'),
  },
  'Study AI again': {
    reach: async (tab) => {
      await button(tab, 'Open Study AI').click();
      await button(tab, 'Start a new thread').click();
      await studyAi(tab).getByRole('button', { name: 'Close Study AI' }).click();
    },
    open: (tab) => press(button(tab, 'Open Study AI')),
    into: (tab) => field(tab, 'Ask Study AI'),
  },
  'a new thread in Study AI': { reach: ask, open: (tab) => press(button(tab, 'Start a new thread')), into: (tab) => field(tab, 'Ask Study AI') },
  'an earlier thread in Study AI': {
    reach: async (tab, ai) => {
      await ask(tab, ai);
      await button(tab, 'Start a new thread').click();
      await studyAi(tab).getByRole('button', { name: 'New thread', exact: true }).click();
    },
    open: (tab) => press(tab.page.getByRole('menuitem', { name: /^Why cristae/ })),
    into: (tab) => field(tab, 'Ask Study AI'),
  },
  'a note made from an answer': {
    reach: ask,
    open: (tab) => press(studyAi(tab).getByRole('button', { name: 'Save as note' })),
    into: (tab) => studyAi(tab).getByRole('textbox', { name: 'Title' }),
  },
  'a change Study AI proposes': {
    reach: async (tab, ai) => {
      ai.callTools([{ id: 'call_1', name: 'create_note', arguments: JSON.stringify({ title: 'Spindles', content: 'Bursts.', deckId: null, deckTitle: null }) }]);
      await button(tab, 'Open Study AI').click();
      await field(tab, 'Ask Study AI').fill('Add spindles');
      await field(tab, 'Ask Study AI').press('Enter');
      await expect(button(tab, 'Edit')).toBeEnabled({ timeout: 15_000 });
    },
    open: (tab) => press(button(tab, 'Edit')),
    into: (tab) => studyAi(tab).getByRole('textbox', { name: 'Title' }),
  },
  'the next question of a quiz': {
    path: '/decks/cells',
    reach: async (tab) => {
      await button(tab, 'Quiz me').click();
      await tab.page.getByRole('radio', { name: 'More membrane' }).click();
    },
    open: (tab) => tab.page.keyboard.press('Enter'),
    into: (tab) => field(tab, 'Your answer'),
  },
  'a quiz question to answer in your own words': {
    path: '/decks/cells',
    reach: async (tab) => {
      await button(tab, 'Quiz me').click();
      await expect(tab.page.getByRole('radio', { name: 'More membrane' })).toBeVisible();
    },
    open: (tab) => press(tab.page.getByRole('radiogroup', { name: 'Questions' }).getByRole('radio', { name: 'Own words' })),
    into: (tab) => field(tab, 'Your answer'),
  },
  'the subjects to learn, in onboarding': {
    onboarding: true,
    reach: async (tab) => {
      await button(tab, 'Get started').click();
      await expect(button(tab, 'Continue')).toBeVisible();
    },
    open: async (tab) => {
      await press(button(tab, 'Continue'));
      await expect(tab.page.getByRole('heading', { name: 'What are you learning?' })).toBeVisible();
    },
    into: (tab) => field(tab, 'Add a subject'),
  },
};

const paragraph = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

async function openAt(tabs: Tabs, path: string) {
  const tab = await tabs.openApp(path, { token: TOKEN });
  await tab.holds();
  await tab.write('createDocument', { id: 'cells', userId: 'alice', contentType: 'deck', title: 'Cell Biology' });
  await tab.write('createNote', 'alice', 'mito', { title: 'Mitochondria', content: 'Cristae fold.', tags: ['exam'], topicId: 'cells' });
  await tab.write('createNote', 'alice', 'krebs', {
    title: 'Krebs cycle',
    content: 'It feeds [[ATP synthase]].',
    tags: [],
    topicId: null,
    flashcard: { front: 'Where?', back: 'The matrix.', hint: '' },
  });
  await tab.write('createDocument', { id: 'week', userId: 'alice', contentType: 'page', title: 'Week 3', content: paragraph('Protons cross the membrane.') });
  await expect(sidebar(tab).getByRole('link', { name: 'Cell Biology' })).toBeVisible({ timeout: 15_000 });
  await expect(main(tab)).toContainText(/\w/);
  if (path === '/pages/week') await expect(field(tab, 'Page title')).toHaveValue('Week 3');
  if (path.startsWith('/notes/')) await expect(tab.title).toHaveValue(/\w/);
  return tab;
}

const written = (place: Locator) => place.evaluate((element) => ('value' in element ? String(element.value) : element.textContent));

for (const [name, { path = '/', onboarding, hold, reach, open, into }] of Object.entries(openers)) {
  test(`letters typed as soon as you open ${name} all go in it`, async ({ api, context, tabs }) => {
    api.accept(TOKEN);
    const ai = await fakeAiRoute(context, TOKEN);
    await presets(context);
    await context.addInitScript(holdableFrames);
    const release = await hold?.(context);
    const tab = onboarding ? await tabs.openApp(path, { onboarding }) : await openAt(tabs, path);
    await reach?.(tab, ai);
    await settle(tab.page);
    // As on a slow computer, which leaves longer between opening something and drawing it.
    if (context.browser()?.browserType().name() === 'chromium') {
      await (await context.newCDPSession(tab.page)).send('Emulation.setCPUThrottlingRate', { rate: 6 });
    }

    await frames(tab.page, 'holdFrames');
    await open(tab);
    // Its "n" starts a new note wherever no field has the cursor.
    await tab.page.keyboard.type('Moon ');
    await frames(tab.page, 'drawFrames');
    await release?.(tab);
    await settle(tab.page);
    await tab.page.keyboard.type('phases');

    await expect(into(tab)).toBeVisible();
    await expect.poll(() => written(into(tab))).toContain('Moon phases');
  });
}
