import type { BrowserContext, Page, TestInfo } from '@playwright/test';

import { expect, test, type AppTab } from '../../storage/browser/fixtures';

const TOKEN = 'browser-token';
const API = 'http://localhost:7072/api';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST',
  'Access-Control-Allow-Headers': 'content-type, x-user-auth',
};

/** The capture-suggest preset, filing every note in Cell Biology with the tags `membranes` and `energy`. */
async function captureSuggest(context: BrowserContext) {
  const sent: { noteId?: unknown }[] = [];
  await context.route(`${API}/ai/completion`, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if ((await request.headerValue('x-user-auth')) !== TOKEN) return route.fulfill({ status: 401, headers: cors });
    const body = request.postDataJSON() as { preset?: string; capture?: { kind?: unknown; tags?: string[]; noteId?: unknown } };
    if (body.preset !== 'capture-suggest' || !body.capture || body.capture.kind != null) {
      return route.fulfill({ status: 500, headers: cors, body: 'Not a deck and tags request' });
    }
    sent.push(body.capture);
    const tags = ['membranes', 'energy'].filter((tag) => body.capture?.tags?.includes(tag));
    const text = { flashcard: null, cloze: null, deckId: 'cells', tags };
    return route.fulfill({
      status: 200,
      headers: { ...cors, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: JSON.stringify(text) }),
    });
  });
  return sent;
}

const details = (page: Page) => page.getByRole('complementary', { name: 'Note details' });

async function bothSchemes(page: Page, testInfo: TestInfo, name: string) {
  await details(page).screenshot({ path: testInfo.outputPath(`${name}.png`) });
  await page.emulateMedia({ colorScheme: 'dark' });
  await details(page).screenshot({ path: testInfo.outputPath(`${name}-dark.png`) });
  await page.emulateMedia({ colorScheme: 'light' });
}

/** A Cell Biology deck and a note holding the tags the AI suggests, under `mode`. */
async function library(tab: AppTab, mode: 'autopilot' | 'copilot') {
  await tab.write('changeAiMode', 'alice', mode);
  await tab.write('createDocument', { id: 'cells', userId: 'alice', contentType: 'deck', title: 'Cell Biology' });
  await tab.write('createNote', 'alice', 'tagged', { title: 'Tagged', content: 'Has the tags.', tags: ['membranes', 'energy'] });
}

async function writeNote(tab: AppTab) {
  await tab.title.fill('Mitochondria');
  await tab.editor.click();
  await tab.page.keyboard.type('Mitochondria have two membranes, and the inner one folds into cristae.');
}

test('asks before filing and tagging a new note under Copilot, in this browser', async ({ api, context, tabs }, testInfo) => {
  api.accept(TOKEN);
  const sent = await captureSuggest(context);
  const tab = await tabs.openApp('/notes/new', { token: TOKEN });
  await tab.holds();
  await library(tab, 'copilot');

  await writeNote(tab);
  const deck = details(tab.page).getByRole('group', { name: 'Add to Cell Biology?' });
  await expect(deck).toBeVisible({ timeout: 15_000 });
  await expect(details(tab.page).getByRole('group', { name: 'Tag it #membranes?' })).toBeVisible();
  await expect(details(tab.page).getByRole('group', { name: 'Tag it #energy?' })).toBeVisible();
  await bothSchemes(tab.page, testInfo, 'copilot-asks');

  await deck.getByRole('button', { name: 'Add' }).click();
  await details(tab.page).getByRole('group', { name: 'Tag it #membranes?' }).getByRole('button', { name: 'Not now' }).click();
  await expect(details(tab.page).getByRole('button', { name: 'Deck: Cell Biology', exact: true })).toBeVisible();
  await bothSchemes(tab.page, testInfo, 'copilot-answered');

  const id = (await tab.path()).split('/').pop();
  expect(await tab.read('getDocument', 'alice', id!)).toMatchObject({ topicId: 'cells', tags: [] });
  expect(sent[0]).toMatchObject({ noteId: id });
});

test('files and tags a new note by itself under Autopilot, in this browser', async ({ api, context, tabs }, testInfo) => {
  api.accept(TOKEN);
  await captureSuggest(context);
  const tab = await tabs.openApp('/notes/new', { token: TOKEN });
  await tab.holds();
  await library(tab, 'autopilot');

  await writeNote(tab);
  await expect(details(tab.page).getByRole('button', { name: 'Deck: Cell Biology', exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(details(tab.page).getByRole('button', { name: 'Remove tag energy' })).toBeVisible();
  await expect(details(tab.page).getByRole('group')).toHaveCount(0);
  await bothSchemes(tab.page, testInfo, 'autopilot-filed');

  const id = (await tab.path()).split('/').pop();
  expect(await tab.read('getDocument', 'alice', id!)).toMatchObject({ topicId: 'cells', tags: ['membranes', 'energy'] });
});

test('files and tags a new note under Autopilot when its writer opens Home straight after the last key', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const sent = await captureSuggest(context);
  const tab = await tabs.openApp('/notes/new', { token: TOKEN });
  await tab.holds();
  await library(tab, 'autopilot');

  await writeNote(tab);
  const id = (await tab.path()).split('/').pop()!;
  await tab.page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(tab.page.getByRole('region', { name: 'Your notes' })).toBeVisible();

  await expect
    .poll(() => tab.read('getDocument', 'alice', id), { timeout: 15_000 })
    .toMatchObject({ topicId: 'cells', tags: ['membranes', 'energy'], content: expect.stringContaining('folds into cristae.') });
  expect(sent).toHaveLength(1);
});
