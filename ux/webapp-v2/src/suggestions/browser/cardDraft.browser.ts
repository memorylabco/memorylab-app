import type { BrowserContext, Page, TestInfo } from '@playwright/test';

import { expect, test } from '../../storage/browser/fixtures';

const TOKEN = 'browser-token';
const API = 'http://localhost:7072/api';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST',
  'Access-Control-Allow-Headers': 'content-type, x-user-auth',
};

const flashcard = { front: 'How do reviews help you remember for longer?', back: 'By being spread further apart', hint: 'Not by cramming' };
const cloze = {
  title: 'Spacing effect',
  text: 'Reviews spaced further apart help you remember for longer. This is called the {{spacing effect}}.',
  answers: ['spacing effect'],
};

/** The capture-suggest preset, which drafts a flashcard when it picks the kind, and files nothing. */
async function captureSuggest(context: BrowserContext) {
  await context.route(`${API}/ai/completion`, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if ((await request.headerValue('x-user-auth')) !== TOKEN) return route.fulfill({ status: 401, headers: cors });
    const { capture } = request.postDataJSON() as { capture: { kind?: string } };
    const card = { pick: { flashcard, cloze: null }, flashcard: { flashcard, cloze: null }, cloze: { flashcard: null, cloze } }[capture.kind ?? ''];
    const text = { flashcard: null, cloze: null, ...card, deckId: null, tags: [] };
    return route.fulfill({
      status: 200,
      headers: { ...cors, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: JSON.stringify(text) }),
    });
  });
}

async function bothSchemes(page: Page, testInfo: TestInfo, name: string) {
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`) });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: testInfo.outputPath(`${name}-dark.png`) });
  await page.emulateMedia({ colorScheme: 'light' });
}

test('a new note shows its drafted card as one line, which opens to read it and make it the other kind', async ({ api, context, tabs }, testInfo) => {
  api.accept(TOKEN);
  await captureSuggest(context);
  const tab = await tabs.openApp('/notes/new', { token: TOKEN });
  await tab.holds();
  const { page } = tab;
  await page.setViewportSize({ width: 1280, height: 800 });
  const details = page.getByRole('complementary', { name: 'Note details' });

  await tab.title.fill('The spacing effect');
  await tab.editor.click();
  await page.keyboard.type('Reviews spread further apart help you remember for longer than cramming the same time into one sitting.');

  const line = details.getByRole('button', { name: 'Flashcard drafted for revision See it' });
  await expect(line).toBeVisible({ timeout: 15_000 });
  expect((await line.boundingBox())!.height).toBeLessThan(40);
  await bothSchemes(page, testInfo, 'drafted');

  await line.click();
  await expect(details.getByText(flashcard.front)).toBeVisible();
  await bothSchemes(page, testInfo, 'flashcard-opened');

  await details.getByRole('button', { name: 'Make it a cloze' }).click();
  await expect(details.getByText('This is called the')).toBeVisible();
  await expect(details.getByRole('button', { name: 'Make it a flashcard' })).toBeEnabled();
  await bothSchemes(page, testInfo, 'cloze-opened');

  const id = (await tab.path()).split('/').pop()!;
  const note = await tab.read('getDocument', 'alice', id);
  expect(note).toMatchObject({ cloze });
  expect(note).not.toHaveProperty('flashcard');
});
