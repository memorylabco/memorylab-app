import { execFile } from 'node:child_process';
import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { JSDOM } from 'jsdom';
import { afterEach, expect, test } from 'vitest';

const SITE = fileURLToPath(new URL('../..', import.meta.url));
const ASTRO = join(dirname(createRequire(import.meta.url).resolve('astro/package.json')), 'astro.js');
// Astro's build finds its packages only from a folder inside this one.
const OUT = join(SITE, 'dist-guest-accounts');
const A_BUILD = 120_000;

afterEach(() => rmSync(OUT, { recursive: true, force: true }));

const build = (guestAccounts: string) =>
  promisify(execFile)(process.execPath, [ASTRO, 'build', '--outDir', OUT], {
    cwd: SITE,
    // Vitest's own variables, such as PROD, would reach the site.
    env: { PATH: process.env.PATH, HOME: process.env.HOME, PUBLIC_GUEST_ACCOUNTS: guestAccounts },
  });

const homePage = () => {
  const main = new JSDOM(readFileSync(join(OUT, 'index.html'), 'utf8')).window.document.querySelector('main')!;
  return {
    text: main.textContent,
    guestLinks: [...main.querySelectorAll('a')].filter((el) => el.textContent === 'Try as a guest').map((el) => el.href),
    signInButtons: [...main.querySelectorAll('button')].filter((el) => el.textContent === 'Get memory lab free').length,
  };
};

const filesOfferingGuests = () =>
  readdirSync(OUT, { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.(html|js)$/.test(file))
    .filter((file) => /Try as a guest|autoTrigger=guest|no account needed/.test(readFileSync(join(OUT, file), 'utf8')));

test('the home page offers a guest account while there are guest accounts', async () => {
  await build('on');
  const { text, guestLinks, signInButtons } = homePage();
  const link = expect.stringMatching(/\/login\?autoTrigger=guest$/);
  expect(guestLinks).toEqual([link, link]);
  expect(signInButtons).toBe(2);
  expect(text).toContain('Start for free — no account needed.');
}, A_BUILD);

test('nothing on the website offers a guest account once there are none', async () => {
  await build('off');
  expect(filesOfferingGuests()).toEqual([]);
  const { text, signInButtons } = homePage();
  expect(signInButtons).toBe(2);
  expect(text).toContain('Start for free.');
}, A_BUILD);

test('the website doesn’t build when the guest accounts setting is neither on nor off', async () => {
  await expect(build('of')).rejects.toThrow(/PUBLIC_GUEST_ACCOUNTS/);
}, A_BUILD);
