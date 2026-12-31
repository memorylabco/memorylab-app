import type { BrowserContext, Page, Route } from '@playwright/test';

import { expect, test, type Tabs } from '../../storage/browser/fixtures';

const TOKEN = 'browser-token';
const API = 'http://localhost:7072/api';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST',
  'Access-Control-Allow-Headers': 'content-type, x-user-auth',
};

const PARTS = /^Context:\n[\s\S]*\n\nSelected text:\n([\s\S]*)\n\nRequest: ([\s\S]*)$/;

/** The content API's `/ai/completion` with the writing-assistant preset, served to the page as a route. */
async function fakeWritingAssist(context: BrowserContext, answer: string) {
  const sent: { selected: string; request: string }[] = [];
  const held: Route[] = [];
  let holding = false;

  await context.route(`${API}/ai/completion`, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const body = request.postDataJSON();
    const parts = body?.preset === 'writing-assistant' && body.messages?.length === 1 ? PARTS.exec(body.messages[0]?.content ?? '') : null;
    if (request.method() !== 'POST' || !parts) return route.fulfill({ status: 400, headers: cors });
    if ((await request.headerValue('x-user-auth')) !== TOKEN) return route.fulfill({ status: 401, headers: cors });
    sent.push({ selected: parts[1]!, request: parts[2]! });
    if (holding) {
      held.push(route);
      return;
    }
    return route.fulfill({ status: 200, headers: { ...cors, 'Content-Type': 'application/json' }, json: { text: answer } });
  });

  return {
    sent,
    hold: () => (holding = true),
    /** Cuts the connection of each reply held. */
    drop: async () => {
      for (const route of held.splice(0)) await route.abort('internetdisconnected').catch(() => {});
    },
  };
}

const prompt = (page: Page) => page.getByRole('dialog', { name: 'Ask AI about the selected text' });

// Whether the page kept each ⌘J from the browser, as the window sees it after every handler has run.
async function recordAskKeys(page: Page) {
  await page.evaluate(() => {
    const kept: boolean[] = [];
    (window as unknown as { askKeys: boolean[] }).askKeys = kept;
    window.addEventListener('keydown', (event) => {
      if (event.key.toLowerCase() === 'j') kept.push(event.defaultPrevented);
    });
  });
  return () => page.evaluate(() => (window as unknown as { askKeys: boolean[] }).askKeys);
}

// The app takes ⌘ on Apple devices and Ctrl elsewhere, and a browser's device emulation can say either.
async function shortcutKey(page: Page) {
  const title = await page.getByRole('button', { name: 'Hide sidebar' }).getAttribute('title');
  return title?.includes('⌘') ? 'Meta' : 'Control';
}

async function openNote(tabs: Tabs, content: string) {
  const tab = await tabs.openApp('/notes/mito', { token: TOKEN });
  await tab.holds();
  await tab.write('createNote', 'alice', 'mito', { title: 'Mitochondria', content, tags: [], topicId: null });
  await expect(tab.editor).toContainText(content.split('\n')[0]!);
  const key = await shortcutKey(tab.page);
  return { ...tab, key, ask: () => tab.page.keyboard.press(`${key}+j`) };
}

test('takes ⌘J from the browser only when text is selected', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  await fakeWritingAssist(context, 'The matrix has enzymes.');
  const tab = await openNote(tabs, 'The matrix holds the enzymes.');
  const askKeys = await recordAskKeys(tab.page);

  await tab.editor.click();
  await tab.page.keyboard.press('End');
  await tab.ask();
  await expect.poll(askKeys).toEqual([false]);
  await expect(prompt(tab.page)).toHaveCount(0);

  await tab.page.keyboard.press('ControlOrMeta+a');
  await tab.ask();

  await expect(prompt(tab.page)).toBeVisible();
  expect(await askKeys()).toEqual([false, true]);
});

test('replaces the selection with the answer, and the note saves it', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeWritingAssist(context, 'The matrix has enzymes.');
  const tab = await openNote(tabs, 'The matrix holds the enzymes.');

  await tab.editor.selectText();
  await tab.ask();
  await prompt(tab.page).getByRole('radio', { name: 'Simplify' }).click();
  await expect(prompt(tab.page)).toContainText('The matrix has enzymes.');
  await prompt(tab.page).getByRole('button', { name: 'Replace' }).click();

  await expect(tab.editor).toHaveText('The matrix has enzymes.');
  await expect.poll(async () => (await tab.read('getDocument', 'alice', 'mito'))?.content).toBe('The matrix has enzymes.');
  expect(ai.sent).toEqual([{ selected: 'The matrix holds the enzymes.', request: expect.stringMatching(/simpl/i) }]);
});

test('a request in flight ends cleanly when the connection drops', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeWritingAssist(context, 'The matrix has enzymes.');
  const tab = await openNote(tabs, 'The matrix holds the enzymes.');
  ai.hold();

  await tab.editor.selectText();
  await tab.ask();
  await prompt(tab.page).getByRole('radio', { name: 'Simplify' }).click();
  await expect.poll(() => ai.sent.length).toBe(1);
  await context.setOffline(true);
  await ai.drop();

  await expect(prompt(tab.page)).toContainText('offline');
  await expect(prompt(tab.page).getByRole('alert')).toHaveCount(0);
  await expect(prompt(tab.page).getByRole('button', { name: 'Replace' })).toBeDisabled();
  await expect(tab.editor).toHaveText('The matrix holds the enzymes.');
});

test('replaces a selection in the revision session’s edit panel, which stays open', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  await fakeWritingAssist(context, 'The matrix has enzymes.');
  const { key, read } = await openNote(tabs, 'The matrix holds the enzymes.');
  const session = await tabs.openApp('/revision/session?notes=mito', { token: TOKEN });
  await expect(session.page.getByText(/^\d+ of \d+$/)).toBeVisible({ timeout: 15_000 });
  await session.page.getByRole('button', { name: 'Edit note' }).click();
  const panel = session.page.getByRole('dialog', { name: 'Edit note' });
  const editor = panel.getByRole('textbox', { name: 'Note' });
  await expect(editor).toHaveText('The matrix holds the enzymes.');

  await editor.selectText();
  await session.page.keyboard.press(`${key}+j`);
  await expect(prompt(session.page).getByRole('textbox', { name: 'Ask AI to change the selection' })).toBeFocused();
  await session.page.keyboard.type('Make it shorter');
  await session.page.keyboard.press('Enter');
  await expect(prompt(session.page)).toContainText('The matrix has enzymes.');
  await session.page.keyboard.press('Escape');
  await expect(prompt(session.page)).toHaveCount(0);
  await expect(panel).toBeVisible();

  await editor.selectText();
  await session.page.keyboard.press(`${key}+j`);
  await prompt(session.page).getByRole('radio', { name: 'Simplify' }).click();
  await expect(prompt(session.page)).toContainText('The matrix has enzymes.');
  await prompt(session.page).getByRole('button', { name: 'Replace' }).click();

  await expect(panel).toBeVisible();
  await expect(editor).toHaveText('The matrix has enzymes.');
  await expect.poll(async () => (await read('getDocument', 'alice', 'mito'))?.content).toBe('The matrix has enzymes.');
});

test('keeps the prompt’s buttons on screen when the selection fills the window', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  await fakeWritingAssist(context, Array.from({ length: 8 }, (_, i) => `Line ${i + 1} of the rewrite.`).join('\n'));
  const tab = await openNote(tabs, Array.from({ length: 30 }, (_, i) => `Paragraph ${i + 1}.`).join('\n\n'));
  await tab.page.setViewportSize({ width: 1280, height: 600 });

  await tab.editor.selectText();
  await tab.ask();
  await prompt(tab.page).getByRole('radio', { name: 'Expand' }).click();
  await expect(prompt(tab.page)).toContainText('Line 8 of the rewrite.');

  for (const name of ['Replace', 'Insert below', 'Discard']) {
    await expect(prompt(tab.page).getByRole('button', { name: new RegExp(`^${name}`) })).toBeInViewport({ ratio: 1 });
  }
});

for (const [scrolled, by] of [
  ['above', 3000],
  ['below', -3000],
] as const) {
  test(`keeps the prompt on screen when the selected text is scrolled ${scrolled} the window`, async ({ api, context, tabs }) => {
    api.accept(TOKEN);
    await fakeWritingAssist(context, 'Shorter.');
    const tab = await openNote(tabs, Array.from({ length: 30 }, (_, i) => `Paragraph ${i + 1}.`).join('\n\n'));
    await tab.page.setViewportSize({ width: 1280, height: 600 });
    const selected = tab.editor.getByText(by > 0 ? 'Paragraph 2.' : 'Paragraph 29.', { exact: true });
    await selected.scrollIntoViewIfNeeded();

    await selected.click({ clickCount: 3 });
    await tab.ask();
    await prompt(tab.page).getByRole('radio', { name: 'Simplify' }).click();
    await expect(prompt(tab.page)).toContainText('Shorter.');
    await tab.editor.getByText('Paragraph 15.', { exact: true }).hover();
    await tab.page.mouse.wheel(0, by);
    await expect(selected).not.toBeInViewport();

    await expect(prompt(tab.page).getByRole('button', { name: /^Replace/ })).toBeInViewport({ ratio: 1 });
  });
}

test('the toolbar holds Ask AI on one row with the other tools of the note at 1280 pixels wide', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  await fakeWritingAssist(context, 'The matrix has enzymes.');
  const tab = await openNote(tabs, 'The matrix holds the enzymes.');
  await tab.page.setViewportSize({ width: 1280, height: 800 });

  const toolbar = tab.page.getByRole('toolbar', { name: 'Formatting' });
  await expect(toolbar.getByRole('button', { name: /^Ask AI/ })).toBeVisible();
  const tools = [toolbar, tab.page.getByRole('button', { name: 'Quiz me' }), tab.page.getByRole('button', { name: 'Note options' })];
  const middles = await Promise.all(tools.map(async (tool) => ((await tool.boundingBox())!.y * 2 + (await tool.boundingBox())!.height) / 2));
  expect(Math.max(...middles) - Math.min(...middles)).toBeLessThan(2);
});
