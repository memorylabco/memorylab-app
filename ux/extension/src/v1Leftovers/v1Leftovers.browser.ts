import { expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { homeOf, type Chrome } from '../browser/chrome';
import { signIn, test } from '../browser/reading';
import { makeDatabases } from '../test/makeDatabases';

const left = JSON.parse(readFileSync(`${import.meta.dirname}/fixtures/1.2.13.json`, 'utf8'));

async function openPanel(browser: Chrome) {
  const panel = await browser.context.newPage();
  await panel.goto(homeOf(browser));
  return panel;
}

test('what a guest left in 1.2.13 outlasts Not now, a failed move and a restart of Chrome, then is added and deleted here', async ({ openChrome, sent }) => {
  const before = await openChrome();
  await before.worker.evaluate(makeDatabases, left.databases);
  await before.worker.evaluate((local) => chrome.storage.local.set(local), left.local);
  const signedOut = await openPanel(before);
  await expect(signedOut.getByRole('heading', { name: 'Sign in to keep your 2 notes and 1 page' })).toBeVisible();
  await signIn(before);
  await signedOut.getByRole('button', { name: 'Not now' }).click();
  await signedOut.getByRole('button', { name: 'Notes from the old Memory Lab' }).click();
  await before.context.setOffline(true);
  await signedOut.getByRole('button', { name: 'Add 2 notes and 1 page' }).click();
  await expect(signedOut.getByRole('heading', { name: /in your account yet$/ })).toBeVisible();
  expect(sent).toEqual([]);
  await before.context.close();

  const after = await openChrome();
  const panel = await openPanel(after);
  await panel.getByRole('button', { name: 'Add 2 notes and 1 page' }).click();

  await expect(panel.getByRole('heading', { name: 'Your 2 notes and 1 page are saved' })).toBeVisible();
  const pushed = sent.filter(({ path }) => path === '/api/sync/push').flatMap(({ body }) => body);
  expect(pushed.map(({ newDocumentState }) => newDocumentState.title).sort()).toEqual(['Economics', 'Opportunity cost', 'Sunk cost', 'Week 1 reading']);
  await expect.poll(() => after.worker.evaluate(() => indexedDB.databases())).toEqual([]);
  await expect.poll(() => after.worker.evaluate(async () => Object.keys(await chrome.storage.local.get(['token', 'refreshToken', 'user', 'isAnonymous'])))).toEqual([]);
});
