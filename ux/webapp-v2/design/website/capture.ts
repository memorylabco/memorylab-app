// Saves the web app's real screens, light and dark, in design/website/captures/, opened on the example library.
// Run from ux/webapp-v2 with `node design/website/capture.ts [part of a name...]`. It starts its own server and calls no AI.
import { chromium, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

type ToolCall = { id: string; name: string; arguments: string };
type Reply = { text?: string; toolCalls?: ToolCall[] };
type Capture = { name: string; path: string; size?: { width: number; height: number }; replies?: Reply[]; act?: (page: Page) => Promise<void> };

const app = fileURLToPath(new URL('../../', import.meta.url));
const out = fileURLToPath(new URL('captures/', import.meta.url));
const only = process.argv.slice(2);

const call = (id: string, name: string, args: unknown): ToolCall => ({ id, name, arguments: JSON.stringify(args) });

const settled = (page: Page) => page.waitForSelector('canvas[aria-busy="false"]', { timeout: 30_000 });

async function ask(page: Page, question: string) {
  await page.getByRole('button', { name: 'Open Study AI' }).click();
  const panel = page.getByRole('complementary', { name: 'Study AI' });
  const box = panel.getByRole('textbox', { name: 'Ask Study AI' });
  await box.fill(question);
  await panel.getByRole('button', { name: 'Send' }).click();
  return panel;
}

const captures: Capture[] = [
  { name: 'home', path: '/' },
  {
    name: 'connection',
    path: '/connections',
    act: async (page) => {
      await settled(page);
      await page
        .getByRole('list', { name: 'Connections in the graph' })
        .getByRole('button', { name: /Inflation causes The fall of the Western Empire/ })
        .press('Enter');
      await page.getByRole('region', { name: 'Connection' }).waitFor();
      await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    },
  },
  {
    name: 'study-ai-answer',
    path: '/notes/forgetting-curve',
    replies: [
      { toolCalls: [call('c1', 'search_notes', { query: 'spac' })] },
      {
        text:
          'Your notes give two reasons.\n\n- **The spacing effect**: the same study spread over time lasts longer than when it is massed into one session.\n- **Overlearning**: going on after you can already recall it gives less benefit than spacing the same effort out.\n\nThe note you’re reading says why: each review flattens the curve, and cramming leaves no later review to do that.',
      },
    ],
    act: async (page) => {
      const panel = await ask(page, 'Why does spacing beat cramming?');
      await panel.getByText('cramming leaves no later review').waitFor({ timeout: 30_000 });
    },
  },
  {
    name: 'study-ai-drafts',
    path: '/decks/deck-memory',
    replies: [
      {
        toolCalls: [
          call('c1', 'create_note', {
            title: 'Sleep and memory',
            content: 'Sleep after learning strengthens new memories. Deep sleep replays what was learned during the day, which helps move it into long-term storage.',
          }),
          call('c2', 'update_note', { id: 'spaced-repetition', addTags: ['sleep'] }),
        ],
      },
    ],
    act: async (page) => {
      const panel = await ask(page, 'Add a note on why sleep helps memory, and tag my spaced repetition note with sleep');
      await panel.getByRole('button', { name: /^Apply/ }).waitFor({ timeout: 30_000 });
    },
  },
];

const server = await createServer({ root: app, configFile: `${app}vite.config.ts`, mode: 'harness', server: { port: 0, host: '127.0.0.1' }, logLevel: 'warn' });
await server.listen();
const base = server.resolvedUrls!.local[0];
const { libraryDocuments } = (await server.ssrLoadModule('/design/website/libraryDocuments.ts')) as typeof import('./libraryDocuments');
const documents = libraryDocuments('alice');

const browser = await chromium.launch();
try {
  for (const capture of captures.filter(({ name }) => only.length === 0 || only.some((part) => name.includes(part)))) {
    for (const theme of ['light', 'dark'] as const) {
      const context = await browser.newContext({ viewport: capture.size ?? { width: 1200, height: 750 }, deviceScaleFactor: 2, colorScheme: theme });
      const replies = [...(capture.replies ?? [])];
      await context.route(/:7072\/api\//, async (route) => {
        const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
        if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
        const reply = route.request().url().endsWith('/ai/completion/stream') ? replies.shift() : undefined;
        if (!reply) return route.fulfill({ status: 500, headers });
        const events = [reply.text, reply.toolCalls && { __tool_calls: reply.toolCalls }].filter(Boolean).map((event) => `data: ${JSON.stringify(event)}\n\n`);
        return route.fulfill({ status: 200, headers: { ...headers, 'Content-Type': 'text/event-stream' }, body: [...events, 'data: [DONE]\n\n'].join('') });
      });
      const page = await context.newPage();
      page.on('pageerror', (error) => console.log('page error:', error.message));
      await page.goto(`${base}src/storage/harness/app.html?db=${capture.name}-${theme}&path=${encodeURIComponent(capture.path)}`);
      await page.waitForFunction(() => 'app' in window);
      await page.evaluate((documents) => (window as any).app.storage.write('storePull', 'alice', documents, { token: null }), documents);
      await page.reload();
      await page.waitForFunction(() => 'app' in window);
      // The app's own fonts, which the test harness leaves out.
      await page.addScriptTag({ type: 'module', url: '/design/website/fonts.ts' });
      await page.waitForTimeout(1500);
      await capture.act?.(page);
      // As a sync would, so the bar doesn't show the conversation waiting to be sent.
      await page.evaluate(async () => {
        const { storage } = (window as any).app;
        await storage.write('storePush', 'alice', await storage.read('documentsToPush', 'alice'), []);
      });
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${out}web-${capture.name}-${theme}.png` });
      console.log(`web-${capture.name}-${theme}.png`);
      await context.close();
    }
  }
} finally {
  await browser.close();
  await server.close();
}
