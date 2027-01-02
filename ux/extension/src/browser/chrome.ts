import { test as base, chromium, expect, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { resolve } from 'node:path';
import { hostRules } from './addresses';

const production = resolve(import.meta.dirname, '../../dist');

export type Chrome = { context: BrowserContext; worker: Worker; id: string };

export const welcomeOf = ({ id }: Pick<Chrome, 'id'>) => `chrome-extension://${id}/welcome.html`;

export async function welcomeTab(browser: Chrome): Promise<Page> {
  const find = () => browser.context.pages().find((page) => page.url() === welcomeOf(browser));
  await expect.poll(() => !!find()).toBe(true);
  return find()!;
}

async function open(profile: string, extension: string): Promise<BrowserContext> {
  const context = await chromium.launchPersistentContext(profile, {
    // Playwright's default headless browser has no extensions.
    channel: 'chromium',
    args: [
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
      '--enable-unsafe-extension-debugging',
      `--host-resolver-rules=${hostRules}`,
      '--ignore-certificate-errors',
    ],
  });
  await context.route('https://site.example/**', (route) => route.fulfill({ contentType: 'text/html', body: 'A page to read' }));
  return context;
}

// Opening Chrome again in the same test keeps its profile, as restarting it does.
export const test = base.extend<{ extension: string; openChrome: (start?: { updated: boolean }) => Promise<Chrome> }>({
  extension: [production, { option: true }],
  openChrome: async ({ extension }, use, testInfo) => {
    const opened: BrowserContext[] = [];
    await use(async ({ updated } = { updated: false }) => {
      const context = await open(testInfo.outputPath('profile'), extension);
      opened.push(context);
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker', { timeout: 10_000 }));
      const browser = { context, worker, id: new URL(worker.url()).host };
      // Chrome installs it again at each start here, but for an update. The tour's tab could otherwise open during a test, and be taken for another.
      if (!updated && (await worker.evaluate(() => chrome.runtime.getManifest().version.startsWith('2.')))) await welcomeTab(browser);
      return browser;
    });
    for (const context of opened) await context.close();
  },
});

export async function pressIconOn({ context, id }: Chrome, url: string) {
  const page = await context.newPage();
  await page.goto(url);
  await page.bringToFront();
  const devTools = await context.browser()!.newBrowserCDPSession();
  const { targetInfos } = await devTools.send('Target.getTargets', { filter: [{}] });
  const tab = targetInfos.find((target) => target.type === 'tab' && target.url === url);
  if (!tab) throw new Error(`No tab shows ${url}`);
  // Playwright's types don't know this command yet.
  await devTools.send('Extensions.triggerAction' as never, { id, targetId: tab.targetId } as never);
}

export const openPanels = ({ worker }: Chrome) =>
  worker.evaluate(async () => {
    const panels = await chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL' as chrome.runtime.ContextType] });
    return panels.map((panel) => panel.documentUrl);
  });

export const homeOf = ({ id }: Chrome) => `chrome-extension://${id}/index.html`;

// Chrome hides a tab's address from an extension without access to it. It always has access to its own pages.
export const readableTabs = ({ worker }: Chrome) =>
  worker.evaluate(async () => (await chrome.tabs.query({})).flatMap(({ url }) => (url && !url.startsWith(chrome.runtime.getURL('')) ? url : [])));
