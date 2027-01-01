import type { BrowserContext } from '@playwright/test';

import { expect, test } from '../../storage/browser/fixtures';

const TOKEN = 'browser-token';
const API = 'http://localhost:7072/api';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST',
  'Access-Control-Allow-Headers': 'content-type, x-user-auth',
};

const text = (value: string) => ({ type: 'text', text: value });
const page = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 2 }, content: [text('Chemiosmotic theory')] },
    { type: 'paragraph', content: [text('Mitchell proposed that the chain pumps protons across the inner membrane.')] },
  ],
};

/**
 * The content API's AI, drafting two notes from any text, and suggesting the deck `cells` for the first. Returns the
 * texts it was sent to draft from.
 */
async function insightExtraction(context: BrowserContext) {
  const sent: string[] = [];
  await context.route(`${API}/ai/completion`, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const body = request.postDataJSON();
    if ((await request.headerValue('x-user-auth')) !== TOKEN) return route.fulfill({ status: 401, headers: cors });
    if (body?.preset === 'capture-suggest' && Array.isArray(body.capture?.decks)) {
      const fits = body.capture.title === 'Chemiosmotic theory' && body.capture.decks.some((deck: { id?: unknown }) => deck.id === 'cells');
      const reply = { flashcard: null, cloze: null, deckId: fits ? 'cells' : null, tags: [] };
      return route.fulfill({ status: 200, headers: cors, json: { text: JSON.stringify(reply) } });
    }
    if (body?.preset !== 'insight-extraction' || typeof body.messages?.[0]?.content !== 'string') {
      return route.fulfill({ status: 400, headers: cors });
    }
    sent.push(body.messages[0].content);
    const insights = [
      { title: 'Chemiosmotic theory', content: 'The chain pumps protons; ATP synthase uses the flow back.' },
      { title: 'Proton gradient', content: 'Built across the *inner* membrane.' },
    ];
    return route.fulfill({ status: 200, headers: cors, json: { text: JSON.stringify({ insights }) } });
  });
  return sent;
}

test('extracts notes from text selected in a page, and saves both from the page, one in the deck suggested, in this browser', async ({
  api,
  context,
  tabs,
}) => {
  api.accept(TOKEN);
  const sent = await insightExtraction(context);
  const tab = await tabs.openApp('/pages/week-3', { token: TOKEN });
  await tab.holds();
  await tab.write('createDocument', {
    id: 'week-3',
    userId: 'alice',
    contentType: 'page',
    title: 'Week 3 — Energy',
    content: page,
  });
  await tab.write('createDocument', { id: 'cells', userId: 'alice', contentType: 'deck', title: 'Cell Biology', customization: { color: '#7FA7D9' } });
  const paragraph = tab.page.getByRole('textbox', { name: 'Page', exact: true }).getByText(/^Mitchell proposed/);
  await expect(paragraph).toBeVisible();

  await paragraph.click({ clickCount: 3 });
  await tab.page.getByRole('toolbar', { name: 'Selection' }).getByRole('button', { name: 'Extract notes' }).click();

  const aside = tab.page.getByRole('complementary', { name: 'Notes from this page' });
  await expect(aside.getByRole('heading', { name: '2 notes from your selection' })).toBeVisible();
  expect(sent).toEqual(['Mitchell proposed that the chain pumps protons across the inner membrane.']);
  await expect(aside.getByRole('article', { name: 'Chemiosmotic theory' })).toContainText('Cell Biology · suggested');
  await aside.getByRole('button', { name: 'Save both' }).click();
  await expect(aside.getByRole('heading', { name: 'Already saved from this page · 2' })).toBeVisible();

  await aside.getByRole('link', { name: /Proton gradient/ }).click();
  await expect(tab.editor).toHaveText('Built across the *inner* membrane.');

  await tab.page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Cell Biology/ }).click();
  const notes = tab.page.getByRole('main');
  await expect(notes.getByText('Chemiosmotic theory')).toBeVisible();
  await expect(notes.getByText('Proton gradient')).toHaveCount(0);
});

test('drafts not yet saved are there, with their edits, after a reload', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  await insightExtraction(context);
  const tab = await tabs.openApp('/pages/week-3', { token: TOKEN });
  await tab.holds();
  await tab.write('createDocument', { id: 'week-3', userId: 'alice', contentType: 'page', title: 'Week 3', content: page });
  const draft = (title: string) => tab.page.getByRole('article', { name: title });
  await tab.page.getByRole('button', { name: 'Extract from the whole page' }).click();
  await draft('Proton gradient').getByRole('button', { name: 'Edit' }).click();
  await draft('Proton gradient').getByRole('textbox', { name: 'Note' }).fill('Built across the membrane.');

  await tab.page.reload();

  await expect(draft('Proton gradient')).toContainText('Built across the membrane.', { timeout: 15_000 });
  await expect(draft('Chemiosmotic theory')).toBeVisible();
});

test('keeps the selection toolbar over the selected text as the page scrolls', async ({ tabs }) => {
  const tab = await tabs.openApp('/pages/long');
  await tab.holds();
  const lines = Array.from({ length: 40 }, (_, index) => ({ type: 'paragraph', content: [text(`Line ${index + 1}`)] }));
  const content = { type: 'doc', content: [...lines.slice(0, 10), page.content[1], ...lines.slice(10)] };
  await tab.write('createDocument', { id: 'long', userId: 'alice', contentType: 'page', title: 'Long', content });
  const paragraph = tab.page.getByRole('textbox', { name: 'Page', exact: true }).getByText(/^Mitchell proposed/);
  await paragraph.click({ clickCount: 3 });
  const toolbar = tab.page.getByRole('toolbar', { name: 'Selection' });
  await expect(toolbar).toBeVisible();
  const top = async () => (await paragraph.boundingBox())!.y;
  const gap = async () => (await top()) - (await toolbar.boundingBox())!.y;
  const [before, gapBefore] = [await top(), await gap()];

  await tab.page.mouse.move(600, 500);
  await tab.page.mouse.wheel(0, 200);

  await expect.poll(top).toBeLessThan(before - 100);
  await expect.poll(gap).toBeCloseTo(gapBefore, 0);
});
