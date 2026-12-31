// Saves a screenshot of every screen on the board, light and dark, beside it in onboarding/screenshots/.
// Run from ux/webapp-v2 with `node design/screenshots.ts [part of an id...]`. It starts its own server on a free port.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const config = fileURLToPath(new URL('vite.config.ts', import.meta.url));
const out = fileURLToPath(new URL('onboarding/screenshots/', import.meta.url));

const server = await createServer({ configFile: config, server: { port: 0, host: '127.0.0.1' }, logLevel: 'warn' });
await server.listen();
const base = server.resolvedUrls!.local[0];
const { screens, size } = (await server.ssrLoadModule('/onboarding/screens.ts')) as typeof import('./onboarding/screens');
const only = process.argv.slice(2);
const chosen = screens.filter((screen) => only.length === 0 || only.some((part) => screen.id.includes(part)));

mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
try {
  for (const screen of chosen) {
    for (const theme of ['light', 'dark']) {
      const page = await browser.newPage({ viewport: size[screen.device], deviceScaleFactor: 2 });
      await page.goto(`${base}frame.html?screen=${screen.id}&theme=${theme}`);
      await page.waitForFunction(() => document.fonts.status === 'loaded' && document.getElementById('root')!.childElementCount > 0);
      await page.screenshot({ path: `${out}${screen.id}-${theme}.png` });
      await page.close();
      console.log(`${screen.label} ${screen.id}-${theme}.png`);
    }
  }
} finally {
  await browser.close();
  await server.close();
}
