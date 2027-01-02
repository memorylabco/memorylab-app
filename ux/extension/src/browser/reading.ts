import type { Page } from '@playwright/test';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { contentApiPort } from './addresses';
import { homeOf, pressIconOn, test as base, type Chrome } from './chrome';

type Sent = { path: string; body: any };

const json = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Private-Network': 'true' };

export const test = base.extend<{ sent: Sent[] }>({
  extension: resolve(import.meta.dirname, '../../dist-browser/extension'),
  // The content API, which drafts one note and saves what it is given.
  sent: async ({}, use) => {
    const sent: Sent[] = [];
    const replies: Record<string, object> = {
      '/api/ai/selection-note': {
        title: 'Opportunity cost',
        explanation: 'What you give up by choosing.',
        content: '> the next best alternative\n\nWhat you give up by choosing.',
        flashcard: { front: 'What is opportunity cost?', back: 'The next best alternative', hint: '' },
        cloze: null,
        deck: { id: 'econ', title: 'Economics' },
        aiMode: 'autopilot',
      },
      '/api/sync/pull': { documents: [], checkpoint: { token: '0' } },
      '/api/sync/push': [],
    };
    const server = createServer(async (request, response) => {
      if (request.method === 'OPTIONS') return response.writeHead(204, json).end();
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk);
      sent.push({ path: request.url!, body: JSON.parse(Buffer.concat(chunks).toString()) });
      response.writeHead(replies[request.url!] ? 200 : 404, json).end(JSON.stringify(replies[request.url!] ?? {}));
    });
    await new Promise<void>((done) => server.listen(contentApiPort, '127.0.0.1', done));
    await use(sent);
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  },
});

export const signIn = ({ worker }: Chrome) =>
  worker.evaluate(() =>
    chrome.storage.local.set({
      agreed: true,
      session: { id: 's', userId: 'u1', email: 'ada@example.com', token: 't', refreshToken: 'r', expiresAt: Date.now() + 3_600_000 },
    }),
  );

export const select = (page: Page, selector: string) =>
  page.evaluate((selector) => getSelection()!.selectAllChildren(document.querySelector(selector)!), selector);

/** Presses the icon on a page that holds `html`, and shows the panel in a tab of its own, as Playwright can't see the side panel. */
export async function readArticle(browser: Chrome, url: string, html: string) {
  await browser.context.route(url, (route) => route.fulfill({ contentType: 'text/html', body: html }));
  await pressIconOn(browser, url);
  // The panel itself would save the selection too.
  await browser.worker.evaluate(() => chrome.sidePanel.setOptions({ enabled: false }));
  const page = browser.context.pages().find((each) => each.url() === url)!;
  const panel = await browser.context.newPage();
  await panel.goto(homeOf(browser));
  return { page, panel };
}
