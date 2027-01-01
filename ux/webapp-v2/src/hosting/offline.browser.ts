import { expect, type Page } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { connectorPage, emailCode, expectWithinPolicy, note, production, signInWithGoogle, staging, test, type Site } from './browser/site';

// The first test in a worker to ask for a release builds it.
test.describe.configure({ timeout: 180_000 });

const title = (page: Page) => page.getByRole('textbox', { name: 'Title' });
const body = (page: Page) => page.getByRole('textbox', { name: 'Note', exact: true });
const listed = (page: Page) => page.getByRole('link', { name: note.title }).first();
const signInButton = (page: Page) => page.getByRole('button', { name: 'Continue with Google' });
const updated = (page: Page) => page.getByText('Memory Lab was updated');
const isLater = (page: Page) => page.evaluate(() => 'laterRelease' in window);
const workers = (page: Page) => page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length);
// Headless browsers show every page as visible, and only the change tells a page that its tab was picked.
const comeBackTo = (page: Page) => page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')));

const scriptIn = (html: string) => /<script type="module"[^>]* src="([^"]+)"/.exec(html)?.[1];

/** The script of the page the browser would open offline, once no other release is on its way in. */
const keptScript = async (page: Page) =>
  scriptIn(
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      // One that is installed can wait for the one before to finish its work, which opens the same kept page.
      const settled = registration?.active && !registration.installing;
      return (settled && (await (await caches.match('/index.html'))?.text())) || '';
    }),
  );
const expectKept = (page: Page, dist: string) =>
  expect
    .poll(() => keptScript(page), { timeout: 45_000, message: 'the release kept for opening offline' })
    .toBe(scriptIn(readFileSync(join(dist, 'index.html'), 'utf8')));

async function signOut({ origin, page }: Site) {
  await page.goto(`${origin}/settings`);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click({ timeout: 15_000 });
  await expect(signInButton(page)).toBeVisible({ timeout: 15_000 });
}

/** Signs in on a release that works offline, and waits until the browser has the note and the release. */
async function signInAndKeep(site: Site, dist: string) {
  const { origin, page, api } = site;
  api.server.save(note);
  await signInWithGoogle(site);
  await page.goto(`${origin}/notes`);
  await expect(listed(page)).toBeVisible({ timeout: 15_000 });
  await expectKept(page, dist);
}

test.describe('with the service worker on', () => {
  test.use({ serviceWorker: 'on' });

  const on = { serviceWorker: 'on' } as const;

  test('opens offline by a reload, an address and a new tab, and syncs what is written and revised there once back online', async ({
    site,
    release,
  }) => {
    const { origin, page, context, api } = site;
    await signInAndKeep(site, await release(production.mode, on));
    site.setOffline(true);

    await page.reload();
    await expect(listed(page)).toBeVisible({ timeout: 30_000 });
    await page.goto(`${origin}/notes/${note.id}`);
    await expect(title(page)).toHaveValue(note.title, { timeout: 30_000 });
    await body(page).fill('Written offline');
    await expect(page.getByText('Saved', { exact: true })).toBeVisible({ timeout: 15_000 });
    const second = await context.newPage();
    await second.goto(`${origin}/revision/session?notes=${note.id}`);
    await second.getByRole('button', { name: 'Show answer' }).click({ timeout: 30_000 });
    await second.getByRole('button', { name: /^Easy/ }).click();
    await expect(second.getByRole('heading', { name: 'Session complete' })).toBeVisible();

    site.setOffline(false);
    await second.reload();
    await expect.poll(() => api.server.get(note.id)?.content, { timeout: 30_000 }).toContain('Written offline');
    await expect.poll(() => api.server.get(note.id)?.reviewData?.repetitions, { timeout: 30_000 }).toBe(1);
    expectWithinPolicy(site);
  });

  test('opens offline to sign-in, with no notes, after signing out', async ({ site, release }) => {
    const { origin, page } = site;
    await signInAndKeep(site, await release(production.mode, on));
    await signOut(site);
    site.setOffline(true);

    await page.goto(`${origin}/notes`);

    await expect(signInButton(page)).toBeVisible({ timeout: 30_000 });
    await expect(page).toHaveURL(`${origin}/login`);
    await expect(listed(page)).toHaveCount(0);
  });

  test('is not installed for a visitor who has not signed in', async ({ site }) => {
    const { origin, page } = site;
    await page.goto(`${origin}/login`);
    await expect(signInButton(page)).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(1000);

    expect(await workers(page)).toBe(0);
    expect(site.asked()).not.toContain('/sw.js');
  });

  test('opens the kept release when the page is answered with a server error, or not at all', async ({ site, release }) => {
    const { page } = site;
    await signInAndKeep(site, await release(production.mode, on));

    for (const how of ['failing', 'never'] as const) {
      site.answerPages(how);
      await page.reload();
      await expect(listed(page), how).toBeVisible({ timeout: 15_000 });
    }
  });

  test('leaves the extension page, and a sign-in on its way back, to the network', async ({ site, release }) => {
    const { origin, page } = site;
    await signInAndKeep(site, await release(production.mode, on));
    site.answerPages('failing');

    for (const path of ['/auth?extensionAuth=true', '/login?nonce=1', '/login?mode=signIn&oobCode=code-1']) {
      expect((await page.goto(`${origin}${path}`))?.status(), path).toBe(503);
    }
    expect((await page.goto(`${origin}/login`))?.status()).toBe(200);
  });

  test('keeps only the files of the release, and lets Google, an email link, the extension and a connector link sign in', async ({ site, release }) => {
    const { origin, page } = site;
    const dist = await release(production.mode, on);
    await signInAndKeep(site, dist);

    await page.goto(`${origin}/auth?extensionAuth=true`);
    await expect(page.getByRole('heading', { name: /signed in to the extension/ })).toBeVisible({ timeout: 15_000 });
    await signOut(site);
    await signInWithGoogle(site);
    await signOut(site);
    await page.goto(`${origin}/login?mode=signIn&oobCode=${emailCode}&apiKey=key-1&lang=en`);
    await page.getByRole('textbox', { name: 'Email' }).fill(site.email);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });
    await page.goto(`${origin}/notes`);
    await expect(listed(page)).toBeVisible({ timeout: 15_000 });
    const connector = `https://${production.apiHost}${connectorPage}`;
    const link = new URL(`${origin}/login?mode=signIn&oobCode=code-1&apiKey=key-1&lang=en`);
    link.searchParams.set('continueUrl', connector);
    // Leaving /login can interrupt its load.
    await page.goto(link.href).catch(() => {});
    await expect(page).toHaveURL(`${connector}?oobCode=code-1`, { timeout: 15_000 });

    await page.goto(`${origin}/notes`);
    const kept = await page.evaluate(async () => {
      const urls: string[] = [];
      for (const name of await caches.keys()) for (const { url } of await (await caches.open(name)).keys()) urls.push(url);
      return urls;
    });
    const files = readdirSync(dist, { recursive: true, encoding: 'utf8' }).map((file) => `${origin}/${file}`);
    // The list of the releases kept is the one entry that isn't a file of theirs.
    expect(kept.filter((url) => !files.includes(url))).toEqual([`${origin}/kept-releases`]);
    expectWithinPolicy(site);
  });

  test('opens a later release at the next opening online, and then offline, fetching only the files that changed', async ({ site, release }) => {
    const { page } = site;
    const [before, later] = [await release(production.mode, on), await release(production.mode, { ...on, later: 'code' })];
    await signInAndKeep(site, before);
    site.deploy(later);

    await page.reload();
    await expect(listed(page)).toBeVisible({ timeout: 15_000 });
    expect(await isLater(page)).toBe(true);
    await expectKept(page, later);
    const unchanged = new Set(readdirSync(join(before, 'assets')));
    expect(site.asked().filter((path) => unchanged.has(path.replace('/assets/', '')))).toEqual([]);

    site.setOffline(true);
    await page.reload();
    await expect(listed(page)).toBeVisible({ timeout: 30_000 });
    expect(await isLater(page)).toBe(true);
  });

  test('keeps a tab left open through a release working, with the parts it has not fetched yet', async ({ site, release }) => {
    const { origin, page } = site;
    const [before, later] = [await release(production.mode, on), await release(production.mode, { ...on, later: 'code' })];
    await signInAndKeep(site, before);
    await page.goto(`${origin}/notes/${note.id}`);
    await expect(title(page)).toHaveValue(note.title, { timeout: 15_000 });
    // The browser's own checks after a page opens are over, so the next is the one made on coming back.
    await page.waitForTimeout(3000);
    site.deploy(later);
    await comeBackTo(page);
    // Chromium would check again by itself, but only after half a minute.
    await expect.poll(() => site.asked().includes('/sw.js'), { timeout: 5000 }).toBe(true);
    await expectKept(page, later);

    await page.getByRole('button', { name: 'Open Study AI' }).click();

    await expect(page.getByRole('complementary', { name: 'Study AI' }).getByRole('textbox')).toBeEnabled({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Quiz me' }).click();
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 15_000 });
    await expect(updated(page)).toHaveCount(0);
    expect(await isLater(page)).toBe(false);
  });

  for (const [name, path] of [
    ['a file of it is missing', /\/StudyAiPanel-[^/]*\.js$/],
    ['its page is still the one before', /^\/index\.html$/],
  ] as const) {
    test(`keeps opening the release before when a later one cannot be fetched whole, as ${name}, and keeps the later once it can`, async ({
      site,
      release,
    }) => {
      const { page } = site;
      const [before, later] = [await release(production.mode, on), await release(production.mode, { ...on, later: 'code' })];
      await signInAndKeep(site, before);
      site.deploy(later);
      site.mix(path, before);
      await comeBackTo(page);
      await expect.poll(() => site.asked().some((asked) => path.test(asked)), { timeout: 15_000 }).toBe(true);
      await expectKept(page, before);

      site.setOffline(true);
      await page.reload();
      await expect(listed(page)).toBeVisible({ timeout: 30_000 });
      expect(await isLater(page)).toBe(false);

      site.setOffline(false);
      site.mix();
      await comeBackTo(page);
      await expectKept(page, later);
    });
  }

  test('opens neither the kept release before nor a tab of it on a database a later one changed, and loses no notes', async ({
    site,
    release,
  }) => {
    const { origin, page, context } = site;
    const [before, later] = [await release(production.mode, on), await release(production.mode, { ...on, later: 'database' })];
    await signInAndKeep(site, before);
    site.deploy(later);
    // So the later release opens, but isn't kept.
    site.lose(/\/StudyAiPanel-[^/]*\.js$/);
    const second = await context.newPage();
    await second.goto(`${origin}/notes/${note.id}`);
    await expect(title(second)).toHaveValue(note.title, { timeout: 30_000 });
    await body(second).fill('Written in the later release');
    await expect(second.getByText('Saved', { exact: true })).toBeVisible({ timeout: 15_000 });
    await second.close();
    site.setOffline(true);

    await comeBackTo(page);
    await expect(updated(page)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/Connect to the internet to open it/)).toBeVisible();
    const third = await context.newPage();
    await expect(third.goto(`${origin}/notes/${note.id}`)).rejects.toThrow();

    site.setOffline(false);
    site.lose();
    await page.goto(`${origin}/notes/${note.id}`);
    await expect(body(page)).toHaveText('Written in the later release', { timeout: 30_000 });
    await expectKept(page, later);
  });

  test('opens a later release offline that was kept before it changed the database, and again after', async ({ site, release }) => {
    const { page } = site;
    const [before, later] = [await release(production.mode, on), await release(production.mode, { ...on, later: 'database' })];
    await signInAndKeep(site, before);
    site.deploy(later);
    await comeBackTo(page);
    await expectKept(page, later);
    site.setOffline(true);

    for (const time of ['first', 'second']) {
      await page.reload();
      await expect(listed(page), time).toBeVisible({ timeout: 30_000 });
      expect(await isLater(page), time).toBe(true);
    }
  });

  for (const [name, setUp] of [
    ['one that works', undefined],
    ['one that breaks every page', 'broken'],
    ['one whose /sw.js cannot be fetched any more', 'unfetched'],
  ] as const) {
    test(`is removed with everything it keeps by a release that switches it off, from ${name}`, async ({ site, release }) => {
      const { page } = site;
      await signInAndKeep(site, await release(production.mode, on));
      if (setUp === 'broken') {
        site.deploy(await release(production.mode, { ...on, broken: true }));
        await expect(async () => {
          await page.reload();
          await expect(page.getByText('Broken')).toBeVisible({ timeout: 1000 });
        }).toPass({ timeout: 30_000 });
      }

      site.deploy(await release(production.mode, { serviceWorker: 'off', later: 'code' }));
      if (setUp === 'unfetched') site.lose(/^\/sw\.js$/);
      if (!setUp) {
        // The page open now is of the release before, which removes nothing itself.
        await comeBackTo(page);
        await expect.poll(() => workers(page), { timeout: 15_000 }).toBe(0);
        await expect.poll(() => page.evaluate(() => caches.keys())).toEqual([]);
      }
      await expect(async () => {
        await page.reload();
        await expect(listed(page)).toBeVisible({ timeout: 5000 });
      }).toPass({ timeout: 60_000 });

      await expect.poll(() => workers(page), { timeout: 15_000 }).toBe(0);
      await expect.poll(() => page.evaluate(() => caches.keys())).toEqual([]);
      site.setOffline(true);
      await expect(page.reload()).rejects.toThrow();
    });
  }
});

for (const [name, environment] of Object.entries({ production, staging })) {
  test.describe(`as this commit sets ${name}`, () => {
    test.use({ environment });

    test('installs no service worker', async ({ site }) => {
      const { origin, page, api } = site;
      api.server.save(note);
      await signInWithGoogle(site);
      await page.goto(`${origin}/notes`);
      await expect(listed(page)).toBeVisible({ timeout: 15_000 });
      await page.waitForTimeout(1000);

      expect(await workers(page)).toBe(0);
      expect(site.asked()).not.toContain('/sw.js');
    });
  });
}
