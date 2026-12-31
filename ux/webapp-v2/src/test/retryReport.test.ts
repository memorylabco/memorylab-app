// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';

const app = resolve(__dirname, '../..');
let dir: string;

beforeEach(() => {
  // Under the app, so the tests in it find Playwright.
  dir = mkdtempSync(join(app, '.retry-report-'));
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Runs Playwright on these tests with one retry, as CI does WebKit's, and gives what it exits with, prints and sums up. */
function run(tests: string) {
  const summary = join(dir, 'summary.md');
  writeFileSync(summary, '');
  writeFileSync(join(dir, 'some.browser.ts'), `import { expect, test } from '@playwright/test';\n${tests}`);
  writeFileSync(
    join(dir, 'playwright.config.ts'),
    `export default { testDir: '.', outputDir: 'results', testMatch: '**/*.browser.ts', retries: 1, reporter: [['${join(app, 'src/test/retryReport.ts')}']], projects: [{ name: 'webkit' }] };`,
  );
  const { status, stdout } = spawnSync('npx', ['playwright', 'test', '--config', join(dir, 'playwright.config.ts')], {
    cwd: app,
    encoding: 'utf8',
    env: { ...process.env, NODE_OPTIONS: '', GITHUB_STEP_SUMMARY: summary },
  });
  return { status, stdout, summary: readFileSync(summary, 'utf8') };
}

const crashesOnce = "test('goes back', ({}, info) => { if (info.retry === 0) throw new Error('page.goBack: Page crashed\\nCall log'); });";

test('a test that passes only when tried again passes the run, and is named with why it failed first', () => {
  const { status, stdout, summary } = run(`${crashesOnce}\ntest('opens', () => {});`);

  expect(status).toBe(0);
  expect(summary).toMatch(/goes back.*some\.browser\.ts.*page\.goBack: Page crashed/);
  expect(summary).not.toContain('opens');
  expect(stdout).toMatch(/^::warning .*goes back.*page\.goBack: Page crashed$/m);
}, 60_000);

test('a test that fails again fails the run, and is not called passed on a second try', () => {
  const { status, summary } = run("test('goes back', () => { throw new Error('Not there'); });");

  expect(status).toBe(1);
  expect(summary).not.toContain('goes back');
}, 60_000);

test('a run with nothing tried again says nothing', () => {
  const { status, stdout, summary } = run("test('opens', () => {});");

  expect(status).toBe(0);
  expect(summary).toBe('');
  expect(stdout).not.toContain('::warning');
}, 60_000);
