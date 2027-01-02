// Saves a screenshot of every screen on the boards, light and dark, in each board's screenshots/ folder. The website's
// whole pages are JPEGs, as PNGs of them are several megabytes each.
// Run from ux/webapp-v2 with `node design/screenshots.ts [part of board/id...]`. It starts its own server on a free port.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

type Shot = { id: string; board: 'onboarding' | 'website'; frame: string; type: 'png' | 'jpeg'; size: { width: number; height: number }; fullPage: boolean; scale: number };

const config = fileURLToPath(new URL('vite.config.ts', import.meta.url));
const server = await createServer({ configFile: config, server: { port: 0, host: '127.0.0.1' }, logLevel: 'warn' });
await server.listen();
const base = server.resolvedUrls!.local[0];
const onboarding = (await server.ssrLoadModule('/onboarding/screens.ts')) as typeof import('./onboarding/screens');
const website = (await server.ssrLoadModule('/website/screens.ts')) as typeof import('./website/screens');
const shots: Shot[] = [
  ...onboarding.screens.map(({ id, device }): Shot => ({ id, board: 'onboarding', frame: 'frame.html', type: 'png', size: onboarding.size[device], fullPage: false, scale: 2 })),
  ...website.screens.map(
    ({ id, device }): Shot => ({ id, board: 'website', frame: 'website/frame.html', type: 'jpeg', size: { width: website.width[device], height: 844 }, fullPage: true, scale: 1.5 }),
  ),
];
const only = process.argv.slice(2);
const chosen = shots.filter((shot) => only.length === 0 || only.some((part) => `${shot.board}/${shot.id}`.includes(part)));

const browser = await chromium.launch();
try {
  for (const shot of chosen) {
    const out = fileURLToPath(new URL(`${shot.board}/screenshots/`, import.meta.url));
    mkdirSync(out, { recursive: true });
    for (const theme of ['light', 'dark']) {
      const page = await browser.newPage({ viewport: shot.size, deviceScaleFactor: shot.scale });
      await page.goto(`${base}${shot.frame}?screen=${shot.id}&theme=${theme}`);
      await page.waitForFunction(() => document.fonts.status === 'loaded' && document.getElementById('root')!.childElementCount > 0);
      await page.waitForFunction(() => !document.querySelector('canvas[aria-busy="true"]'), undefined, { timeout: 30_000 });
      await page.waitForLoadState('networkidle');
      const file = `${shot.id}-${theme}.${shot.type === 'png' ? 'png' : 'jpg'}`;
      await page.screenshot({ path: `${out}${file}`, type: shot.type, ...(shot.type === 'jpeg' ? { quality: 82 } : {}), fullPage: shot.fullPage });
      await page.close();
      console.log(file);
    }
  }
} finally {
  await browser.close();
  await server.close();
}
