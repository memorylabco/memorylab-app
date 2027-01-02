import { expect, type Page } from '@playwright/test';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { contentApiPort } from '../browser/addresses';
import { homeOf, pressIconOn, test as base, type Chrome } from '../browser/chrome';

const article = 'https://site.example/cost';

type Sent = { path: string; body: any };

const json = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Private-Network': 'true' };

const test = base.extend<{ sent: Sent[] }>({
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

const signIn = ({ worker }: Chrome) =>
  worker.evaluate(() =>
    chrome.storage.local.set({
      session: { id: 's', userId: 'u1', email: 'ada@example.com', token: 't', refreshToken: 'r', expiresAt: Date.now() + 3_600_000 },
    }),
  );

const select = (page: Page, selector: string) =>
  page.evaluate((selector) => getSelection()!.selectAllChildren(document.querySelector(selector)!), selector);

// Playwright can't press the browser's own menu, so this stands in for the press, and the icon's gives access to the tab.
const pressMenuItem = ({ worker }: Chrome) =>
  worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: 'https://site.example/*' });
    (chrome.contextMenus.onClicked as any).dispatch({ menuItemId: 'save-selection', frameId: 0, selectionText: 'not read from the page' }, tab);
  });

test('a selection is read from a real page with the text around it, and its note shows in the panel', async ({ openChrome, sent }) => {
  const browser = await openChrome();
  await signIn(browser);
  await browser.context.route(article, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<title>Opportunity cost explained</title>
        <style>.gone { display: none } .unseen { visibility: hidden } .faded { opacity: 0 }</style>
        <nav>Menu</nav>
        <p>${'Economics is about choices. '.repeat(10)}</p>
        <p>Every choice has a cost.<br>It is <span id="chosen">the next <b>best</b> alternative</span> you give up.</p>
        <p class="gone">Hidden</p><p class="unseen">Hidden too</p><p class="faded">And this</p><script>const notText = 1;</script>
        <ul><li>${'One more line. '.repeat(20)}</li><li>Too far</li></ul>`,
    }),
  );
  await pressIconOn(browser, article);
  // Playwright can't see the side panel, so a tab shows its page, and the panel itself would save the selection too.
  await browser.worker.evaluate(() => chrome.sidePanel.setOptions({ enabled: false }));
  const page = browser.context.pages().find((each) => each.url() === article)!;
  await select(page, '#chosen');
  const panel = await browser.context.newPage();
  await panel.goto(homeOf(browser));

  await pressMenuItem(browser);

  const note = panel.getByRole('article', { name: 'Saved note' });
  await expect(note.getByText('the next best alternative', { exact: true })).toBeVisible();
  await note.getByRole('button', { name: /^Flashcard drafted for revision/ }).click();
  await expect(note.getByText('What is opportunity cost?')).toBeVisible();
  expect(sent.map(({ path }) => path)).toEqual(['/api/ai/selection-note', '/api/sync/push']);
  expect(sent[0]!.body).toEqual({
    selection: 'the next best alternative',
    before: `${'Economics is about choices. '.repeat(10).trim()}\nEvery choice has a cost. It is`,
    after: `you give up.\n${'One more line. '.repeat(20).trim()}`,
    pageTitle: 'Opportunity cost explained',
    url: article,
  });
  expect(sent[1]!.body).toMatchObject([{ newDocumentState: { title: 'Opportunity cost', topicId: 'econ', flashcard: { front: 'What is opportunity cost?' } } }]);
});

test('the shortcut has a key, which Chrome lets the person change', async ({ openChrome }) => {
  const { worker } = await openChrome();

  const commands = await worker.evaluate(() => chrome.commands.getAll());

  expect(commands).toContainEqual(expect.objectContaining({ name: 'save-selection', shortcut: expect.stringMatching(/Alt\+Shift\+S|⌥⇧S/) }));
});
