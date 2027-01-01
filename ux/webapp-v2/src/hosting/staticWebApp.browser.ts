import { expect, type Page } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { connectorPage, emailCode, expectWithinPolicy, note, openAllNotes, otherPage, production, signInWithGoogle, staging, test, type Site } from './browser/site';

test('signs in with Google and syncs at the web app address, all within its content security policy', async ({ site }) => {
  const { page, api } = site;
  api.server.save(note);

  await signInWithGoogle(site);
  await openAllNotes(page);

  await expect(page.getByText(note.title)).toBeVisible({ timeout: 15_000 });
  expectWithinPolicy(site);
});

test('opens a note from its address, without cross-origin isolation', async ({ site }) => {
  const { origin, page, api } = site;
  api.server.save(note);
  await signInWithGoogle(site);
  await openAllNotes(page);
  await expect(page.getByText(note.title)).toBeVisible({ timeout: 15_000 });

  await page.goto(`${origin}/notes/${note.id}`);

  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue(note.title, { timeout: 15_000 });
  // In WebKit the page itself is opened without the header.
  const policy = await page.evaluate(async () => (await fetch(location.href)).headers.get('cross-origin-opener-policy'));
  expect(policy).toBe('same-origin-allow-popups');
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(false);
  expectWithinPolicy(site);
});

test('refreshes an ID token the content API calls expired, within the content security policy', async ({ site }) => {
  const { page, api, tokens } = site;
  api.server.save(note);
  api.accept(tokens.refreshed);

  await signInWithGoogle(site);
  await openAllNotes(page);

  await expect(page.getByText(note.title)).toBeVisible({ timeout: 15_000 });
  expect(api.received.at(-1)?.token).toBe(tokens.refreshed);
  expectWithinPolicy(site);
});

test('signs in by an email link over a slow connection where someone is signed in already', async ({ site }) => {
  const { origin, page, account, api, tokens } = site;
  api.server.save(note);
  await signInWithGoogle(site);
  await page.evaluate((email) => localStorage.setItem('emailForSignIn', email), site.email);
  account.answerAfterMs = 3000;

  await page.goto(`${origin}/login?mode=signIn&oobCode=${emailCode}&apiKey=key-1&lang=en`);

  await expect.poll(() => site.registered, { timeout: 30_000 }).toEqual([tokens.first]);
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible({ timeout: 15_000 });
  expectWithinPolicy(site);
});

test('blocks a script and a connection its content security policy does not name', async ({ site }) => {
  const { origin, page } = site;
  expect((await page.goto(`${origin}/login`))?.status()).toBe(200);

  const ran = await page.evaluate(() => {
    const script = document.createElement('script');
    script.textContent = 'window.unnamedScriptRan = true';
    document.head.append(script);
    return 'unnamedScriptRan' in window;
  });
  const connected = await page.evaluate(() =>
    fetch('https://example.com/', { mode: 'no-cors' }).then(
      () => true,
      () => false,
    ),
  );

  expect(ran).toBe(false);
  expect(connected).toBe(false);
});

test.describe('setup', () => {
  test.use({ onboarded: false });

  const welcome = { name: 'Welcome to Memory Lab' };
  const mode = { name: 'How should AI file your new notes?' };
  const decks = { name: 'What are you learning?' };

  test("moves between its steps with the browser's buttons, starts again on a reload, and is left behind once finished", async ({ site }) => {
    const { origin, page } = site;
    // At the same address, as Playwright's WebKit can crash going forward from one site to another.
    const before = `${origin}${otherPage}`;
    await signInWithGoogle(site);
    await expect(page.getByRole('heading', welcome)).toBeVisible({ timeout: 15_000 });
    await page.goto(before);
    await page.goto(`${origin}/notes`);
    await expect(page.getByRole('heading', welcome)).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Get started' }).click();
    await page.getByRole('radio', { name: 'Copilot' }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: 'Biology' }).click();

    await page.goBack();
    await expect(page.getByRole('radio', { name: 'Copilot' })).toBeChecked();
    await page.goForward();
    await expect(page.getByRole('button', { name: 'Biology' })).toHaveAttribute('aria-pressed', 'true');

    await page.reload();
    await expect(page.getByRole('heading', welcome)).toBeVisible({ timeout: 15_000 });
    await page.goBack();
    await expect(page).toHaveURL(before);

    await page.goForward();
    await page.getByRole('button', { name: 'Get started' }).click({ timeout: 15_000 });
    await expect(page.getByRole('heading', mode)).toBeVisible();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByRole('heading', decks)).toBeVisible();
    await page.getByRole('button', { name: /add decks later/ }).click();
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
    await expect(page).toHaveURL(`${origin}/`);
    await page.goBack();
    await expect(page).toHaveURL(before);
    expectWithinPolicy(site);
  });
});

for (const [name, environment] of Object.entries({ production, staging })) {
  test.describe(`the component gallery on ${name}`, () => {
    test.use({ environment });

    test('is an unknown address: sign-in when signed out, Not found when signed in', async ({ site }) => {
      const { origin, page } = site;

      await page.goto(`${origin}/gallery`);
      await expect(page).toHaveURL(`${origin}/login`, { timeout: 15_000 });

      await signInWithGoogle(site);
      await page.goto(`${origin}/gallery`);
      await expect(page.getByRole('heading', { name: 'Not found' })).toBeVisible({ timeout: 15_000 });
    });

    test('is in none of the files deployed', async ({ built }) => {
      const dist = await built(environment.mode);
      const files = readdirSync(dist, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());

      const holding = files.filter((file) => /gallery/i.test(file.name + readFileSync(join(file.parentPath, file.name), 'latin1')));

      expect(files.length).toBeGreaterThan(0);
      expect(holding.map((file) => file.name)).toEqual([]);
    });
  });

  test.describe(`a connector email link on ${name}`, () => {
    test.use({ environment });

    test('goes back to the connector with its code, leaving no page behind that would send it again', async ({ site }) => {
      const { origin, page } = site;
      const connector = `https://${environment.apiHost}${connectorPage}`;
      const link = new URL(`${origin}/login?mode=signIn&oobCode=code-1&apiKey=key-1&lang=en`);
      link.searchParams.set('continueUrl', connector);
      await page.goto(connector);

      // Leaving /login can interrupt its load.
      await page.goto(link.href).catch(() => {});

      await expect(page).toHaveURL(`${connector}?oobCode=code-1`, { timeout: 15_000 });
      await page.goBack();
      await expect(page).toHaveURL(connector);
      expectWithinPolicy(site);
    });
  });
}

test.describe('built for staging', () => {
  test.use({ environment: staging });

  test("signs in and syncs at staging's address with staging's content API, within its policy", async ({ site }) => {
    const { page, api } = site;
    api.server.save(note);

    await signInWithGoogle(site);
    await openAllNotes(page);

    await expect(page.getByText(note.title)).toBeVisible({ timeout: 15_000 });
    expectWithinPolicy(site);
  });

  test("refuses a connection to production's content API", async ({ site }) => {
    const { origin, page } = site;
    expect((await page.goto(`${origin}/login`))?.status()).toBe(200);

    const connected = await page.evaluate(() =>
      fetch('https://sync.memorylab.co/api/health', { mode: 'no-cors' }).then(
        () => true,
        () => false,
      ),
    );

    expect(connected).toBe(false);
  });
});

test.describe('a database a later release has opened', () => {
  // The first test in a worker builds both releases.
  test.describe.configure({ timeout: 240_000 });

  const updated = (page: Page) => page.getByText('Memory Lab was updated');
  const title = (page: Page) => page.getByRole('textbox', { name: 'Title' });
  const body = (page: Page) => page.getByRole('textbox', { name: 'Note', exact: true });
  const deckNames = (page: Page) => page.getByRole('navigation', { name: 'Main' }).getByRole('region', { name: 'Decks' }).getByRole('link');
  // Headless browsers show every page as visible, and only the change tells a page that its tab was picked.
  const comeBackTo = (page: Page) => page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')));
  // The name of the lock only the worker holding the database holds too.
  const holder = (page: Page) =>
    page.evaluate(async () => {
      const { held = [] } = await navigator.locks.query();
      const client = held.find((lock) => lock.name === 'memorylab-database')?.clientId;
      return held.find((lock) => lock.clientId === client && lock.name?.startsWith('memorylab-database-'))?.name;
    });
  const scriptOf = (page: Page) => page.evaluate(() => document.querySelector<HTMLScriptElement>('script[type=module]')!.src);

  /** Signs in on this release with a note open, then opens a later release in a second tab, which changes the database. */
  async function openLater(site: Site, later: string) {
    const { origin, page, api, context } = site;
    api.server.save(note);
    await signInWithGoogle(site);
    await page.goto(`${origin}/notes/${note.id}`);
    await expect(title(page)).toHaveValue(note.title, { timeout: 15_000 });
    const before = await holder(page);
    site.deploy(later);
    const second = await context.newPage();
    await second.goto(`${origin}/notes`);
    // Until it holds the database, the first tab can answer for it, from a database not yet changed.
    await expect.poll(async () => ((await holder(second)) ?? before) !== before, { timeout: 15_000 }).toBe(true);
    await second.getByRole('link', { name: note.title }).first().click();
    await expect(title(second)).toHaveValue(note.title, { timeout: 15_000 });
    return second;
  }

  test('makes a tab of the release before reload to the later one, at the same address, when it comes back into view', async ({
    site,
    built,
  }) => {
    const { origin, page } = site;
    const second = await openLater(site, await built(production.mode, true));
    const script = await scriptOf(page);

    await comeBackTo(page);

    await expect.poll(() => scriptOf(page).catch(() => script), { timeout: 30_000 }).toBe(await scriptOf(second));
    await expect(page).toHaveURL(`${origin}/notes/${note.id}`);
    await expect(title(page)).toHaveValue(note.title, { timeout: 15_000 });
    await expect(updated(page)).toHaveCount(0);
    expectWithinPolicy(site);
  });

  test('keeps what is written and made in a tab of the release before until it reloads', async ({ site, built }) => {
    const { page } = site;
    const [before, later] = [await built(production.mode), await built(production.mode, true)];
    const second = await openLater(site, later);
    // The release before is back at the address, so a reload can't help yet.
    site.deploy(before);
    await second.close();
    await comeBackTo(page);
    await expect(updated(page)).toBeVisible({ timeout: 30_000 });

    await body(page).fill('Written before the reload');
    await page.getByRole('button', { name: 'New deck' }).click();
    await page.getByRole('dialog').getByRole('textbox').first().fill('Latin');
    await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click();
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(updated(page)).toBeVisible();

    site.deploy(later);
    await page.getByRole('button', { name: 'Try again' }).click();
    // The deck's name is still in its box, as nothing has said it was saved.
    await page.getByRole('button', { name: 'Reload' }).click();

    await expect(body(page)).toHaveText('Written before the reload', { timeout: 15_000 });
    await expect(deckNames(page).filter({ hasText: 'Latin' })).toHaveCount(1);
    expectWithinPolicy(site);
  });

  test('leaves a tab of the later release working beside one of the release before, which saves through it', async ({ site, built }) => {
    const { page } = site;
    const [before, later] = [await built(production.mode), await built(production.mode, true)];
    const second = await openLater(site, later);
    site.deploy(before);
    await comeBackTo(page);
    await expect(updated(page)).toBeVisible({ timeout: 30_000 });

    await body(second).fill('Written in the later release');
    await expect(body(page)).toHaveText('Written in the later release', { timeout: 15_000 });
    await title(page).fill('Named in the release before');

    await expect(title(second)).toHaveValue('Named in the release before', { timeout: 15_000 });
    await expect(updated(second)).toHaveCount(0);
  });

  test('makes a tab reload once, not again and again, while a deployment is still reaching every server', async ({ site, built }) => {
    const { page } = site;
    const [before, later] = [await built(production.mode), await built(production.mode, true)];
    await openLater(site, later);
    site.deploy(before, later);
    let loads = 0;
    page.on('load', () => loads++);

    await comeBackTo(page);
    await expect.poll(() => loads, { timeout: 30_000 }).toBe(1);
    await expect(title(page)).toHaveValue(note.title, { timeout: 15_000 });
    await comeBackTo(page);

    await expect(updated(page)).toBeVisible({ timeout: 15_000 });
    expect(loads).toBe(1);
  });

  test('stops a tab from reloading over text typed outside a note', async ({ site, built }) => {
    const { page } = site;
    const [before, later] = [await built(production.mode), await built(production.mode, true)];
    const second = await openLater(site, later);
    site.deploy(before);
    await second.close();
    await comeBackTo(page);
    await expect(updated(page)).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'New deck' }).click();
    const name = page.getByRole('dialog').getByRole('textbox').first();
    await name.fill('Latin');

    site.deploy(later);
    await comeBackTo(page);
    await expect(page.getByText(/typed outside a note or page/)).toBeVisible({ timeout: 15_000 });
    site.deploy(before);
    await page.evaluate(() => void window.dispatchEvent(new Event('online')));
    await page.getByRole('button', { name: 'Try again' }).click();

    await expect(name).toHaveValue('Latin');
  });

  test('warns of text typed after it said what is written is kept, and at Reload of any typed since', async ({ site, built }) => {
    const { page } = site;
    const [before, later] = [await built(production.mode), await built(production.mode, true)];
    const second = await openLater(site, later);
    site.deploy(before);
    await second.close();
    await comeBackTo(page);
    await expect(updated(page)).toBeVisible({ timeout: 30_000 });
    site.deploy(later);
    await body(page).fill('Written just now');
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByText(/written here is kept/)).toBeVisible({ timeout: 15_000 });
    const loss = page.getByText(/typed outside a note or page/);

    await page.getByRole('button', { name: 'New deck' }).click();
    const name = page.getByRole('dialog').getByRole('textbox').first();
    await name.fill('Latin');
    await expect(loss).toBeVisible();
    await name.fill('');
    await expect(loss).toHaveCount(0);

    // Typed and pressed before the page could draw the warning.
    await name.evaluate((field: HTMLInputElement) => {
      const value = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!;
      value.set!.call(field, 'Latin');
      field.dispatchEvent(new Event('input', { bubbles: true }));
      [...document.querySelectorAll('button')].find((button) => button.textContent === 'Reload')!.click();
    });
    await expect(loss).toBeVisible();
    await expect(name).toHaveValue('Latin');
  });

  test('says a note is not kept when the browser refuses to keep its text', async ({ site, built }) => {
    const { page } = site;
    const [before, later] = [await built(production.mode), await built(production.mode, true)];
    const second = await openLater(site, later);
    site.deploy(before);
    await second.close();
    await comeBackTo(page);
    await expect(updated(page)).toBeVisible({ timeout: 30_000 });
    await page.evaluate(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      };
    });

    site.deploy(later);
    await body(page).fill('Kept nowhere');
    await page.getByRole('button', { name: 'Try again' }).click();

    await expect(page.getByText(/couldn’t keep what you’ve written/)).toBeVisible({ timeout: 15_000 });
    await expect(body(page)).toHaveText('Kept nowhere');
  });

  test('saves after the reload what was made more than an hour before it', async ({ site, built }) => {
    const { page } = site;
    const [before, later] = [await built(production.mode), await built(production.mode, true)];
    const second = await openLater(site, later);
    site.deploy(before);
    await second.close();
    await comeBackTo(page);
    await expect(updated(page)).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'New deck' }).click();
    await page.getByRole('dialog').getByRole('textbox').first().fill('Latin');
    await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click();
    site.deploy(later);
    await page.getByRole('button', { name: 'Try again' }).click();
    const reload = page.getByRole('button', { name: 'Reload' });
    await expect(reload).toBeVisible({ timeout: 15_000 });

    await page.evaluate(() => {
      for (const key of Object.keys(sessionStorage).filter((name) => name.endsWith('unsent-writes'))) {
        const writes = JSON.parse(sessionStorage.getItem(key)!) as { sentAt: number }[];
        sessionStorage.setItem(key, JSON.stringify(writes.map((write) => ({ ...write, sentAt: write.sentAt - 5 * 60 * 60 * 1000 }))));
      }
    });
    await reload.click();

    await expect(deckNames(page).filter({ hasText: 'Latin' })).toHaveCount(1, { timeout: 15_000 });
  });

  test('leaves the email typed on a signed-out tab in its box', async ({ site, built }) => {
    const { origin, page, context } = site;
    const [before, later] = [await built(production.mode), await built(production.mode, true)];
    await page.goto(`${origin}/login`);
    const email = page.getByRole('textbox', { name: 'Email' });
    await email.fill('alex@example.com');
    // A page shows before it has fetched its worker, which only its own release has.
    await expect.poll(site.workerFetched, { timeout: 15_000 }).toBe(true);
    site.deploy(later);
    const second = await context.newPage();
    await second.goto(`${origin}/login`);
    await expect(second.getByRole('textbox', { name: 'Email' })).toBeVisible({ timeout: 15_000 });
    await expect.poll(site.workerFetched, { timeout: 15_000 }).toBe(true);
    site.deploy(before);

    // Nothing on this page says when the later release has opened the database, so each tab takes it in turn.
    await expect(async () => {
      await comeBackTo(second);
      await second.waitForTimeout(500);
      await comeBackTo(page);
      await expect(updated(page)).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 30_000 });
    await expect(email).toHaveValue('alex@example.com');
  });

  test('is left unopened by the release before, which says so, and opens in the later one with its notes', async ({ site, built }) => {
    const { origin, page } = site;
    const [before, later] = [await built(production.mode), await built(production.mode, true)];
    const second = await openLater(site, later);
    await body(second).fill('Written in the later release');
    await expect(second.getByText('Saved', { exact: true })).toBeVisible({ timeout: 15_000 });
    await second.close();
    site.deploy(before);

    await page.goto(`${origin}/notes/${note.id}`);
    await expect(page.getByRole('heading', { name: 'Memory Lab was updated' })).toBeVisible({ timeout: 30_000 });
    await expect(title(page)).toHaveCount(0);

    site.deploy(later);
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(body(page)).toHaveText('Written in the later release', { timeout: 30_000 });
    expectWithinPolicy(site);
  });
});

test.describe('a release that takes away the files of the one before', () => {
  // The first test in a worker builds both releases.
  test.describe.configure({ timeout: 240_000 });

  const updated = (page: Page) => page.getByText('Memory Lab was updated', { exact: true });
  const title = (page: Page) => page.getByRole('textbox', { name: 'Title' });
  const body = (page: Page) => page.getByRole('textbox', { name: 'Note', exact: true });
  const reload = (page: Page) => page.getByRole('button', { name: 'Reload', exact: true });
  const scriptOf = (page: Page) => page.evaluate(() => document.querySelector<HTMLScriptElement>('script[type=module]')!.src);
  const crashed = (page: Page) => page.getByText('Unexpected Application Error');

  /** Signs in with a note open. */
  async function openNote({ api, origin, page, ...site }: Site) {
    api.server.save(note);
    await signInWithGoogle({ api, origin, page, ...site });
    await page.goto(`${origin}/notes/${note.id}`);
    await expect(title(page)).toHaveValue(note.title, { timeout: 15_000 });
    return scriptOf(page);
  }

  const couldNotOpen = (page: Page) => page.getByText('Memory Lab couldn’t open your notes', { exact: true });

  /** Marks the page, and returns whether it is still the same one, not one a reload opened. */
  async function mark(page: Page) {
    await page.evaluate(() => void Object.assign(window, { marked: true }));
    return () => page.evaluate(() => 'marked' in window);
  }

  test('leaves the sign-in page in use when the storage worker cannot be fetched, and offers a reload', async ({ site }) => {
    const { origin, page } = site;
    const google = page.getByRole('button', { name: 'Continue with Google' });
    let shown!: () => void;
    site.lose(/\/worker-[^/]*\.js$/, undefined, new Promise<void>((resolve) => (shown = resolve)));
    await page.goto(`${origin}/login`, { waitUntil: 'commit' });
    await expect(google).toBeVisible({ timeout: 15_000 });
    const same = await mark(page);
    shown();

    await expect(couldNotOpen(page)).toBeVisible({ timeout: 15_000 });
    await expect(google).toBeVisible();
    expect(await same()).toBe(true);
    site.lose();
    await reload(page).click();

    await expect(couldNotOpen(page)).toHaveCount(0, { timeout: 15_000 });
    await expect(google).toBeVisible({ timeout: 15_000 });
    expect(await same()).toBe(false);
  });

  test('leaves an open note in use when its tab takes over the database and cannot fetch its code', async ({ site }) => {
    const { context, origin, page } = site;
    await openNote(site);
    // Opened in the background, so it reads through the first tab and hasn't needed the database's code.
    const second = await context.newPage();
    await second.addInitScript(() => {
      let state = 'hidden';
      Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: () => state });
      Object.assign(window, { show: () => void ((state = 'visible'), document.dispatchEvent(new Event('visibilitychange'))) });
    });
    await second.goto(`${origin}/notes/${note.id}`);
    await expect(title(second)).toHaveValue(note.title, { timeout: 15_000 });
    const same = await mark(second);
    site.lose(/\.wasm$/);
    await second.evaluate(() => (window as unknown as { show(): void }).show());

    await expect(couldNotOpen(second)).toBeVisible({ timeout: 30_000 });
    await expect(title(second)).toHaveValue(note.title);
    await expect(title(second)).toBeVisible();
    expect(await same()).toBe(true);
  });

  test('stops saying the notes cannot be opened once the code of the database is fetched, after another tab held it', async ({ site }) => {
    const { context, origin, page } = site;
    site.lose(/\.wasm$/);
    await page.goto(`${origin}/login`);
    await expect(couldNotOpen(page)).toBeVisible({ timeout: 30_000 });
    site.lose();
    const second = await context.newPage();
    await second.goto(`${origin}/login`);
    await expect(second.getByRole('button', { name: 'Continue with Google' })).toBeVisible({ timeout: 15_000 });
    await second.waitForTimeout(1000);
    await second.close();

    await expect(couldNotOpen(page)).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  });

  for (const [name, use] of [
    ['a quiz is started', (page: Page) => page.getByRole('button', { name: 'Quiz me' }).click()],
    ['Study AI is opened', (page: Page) => page.getByRole('button', { name: 'Open Study AI' }).click()],
  ] as const) {
    test(`says v2 was updated when ${name}, and opens the new release at the same address with what was written`, async ({ site, built }) => {
      const { origin, page } = site;
      const script = await openNote(site);
      await body(page).fill('Written before the reload');
      site.deploy(await built(production.mode, true));

      await use(page);

      await expect(updated(page)).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText(/Check your connection/)).toHaveCount(0);
      await expect(crashed(page)).toHaveCount(0);
      await expect(body(page)).toHaveText('Written before the reload');
      await reload(page).click();

      await expect.poll(() => scriptOf(page).catch(() => script), { timeout: 30_000 }).not.toBe(script);
      await expect(page).toHaveURL(`${origin}/notes/${note.id}`);
      await expect(body(page)).toHaveText('Written before the reload', { timeout: 15_000 });
      await use(page);
      await expect(updated(page)).toHaveCount(0);
      expectWithinPolicy(site);
    });
  }

  for (const [name, file, write] of [
    ['a formula', /\/tex-/, (page: Page) => page.keyboard.type('$x^2$ is')],
    ['a table', /\/tableTools-/, (page: Page) => page.getByRole('button', { name: 'Insert table' }).click()],
  ] as const) {
    test(`says v2 was updated when ${name} is put in a note, which can still be written in`, async ({ site, built }) => {
      const { page } = site;
      await openNote(site);
      site.deploy(await built(production.mode, true));
      // Both releases have the same file here, as only a change to it renames it.
      site.lose(file);

      await body(page).click();
      await write(page);

      await expect(updated(page)).toBeVisible({ timeout: 15_000 });
      await page.keyboard.type(' a square');
      await expect(body(page)).toContainText('a square');
    });
  }

  test('says v2 was updated when its style is still gone after a reload', async ({ site, built }) => {
    const { origin, page } = site;
    await openNote(site);
    // The page comes from the release before while what it asks for comes from the later one, as part-way through a deployment.
    site.deploy(await built(production.mode), await built(production.mode, true));
    site.lose(/\/index-[^/]*\.css$/);
    await page.goto(`${origin}/notes/${note.id}`);

    await expect(updated(page)).toBeVisible({ timeout: 30_000 });
    await expect(title(page)).toHaveValue(note.title);
  });

  test('warns before a reload that would lose what is typed outside a note', async ({ site, built }) => {
    const { page } = site;
    await openNote(site);
    site.deploy(await built(production.mode, true));
    await page.getByRole('button', { name: 'New deck' }).click();
    const name = page.getByRole('dialog').getByRole('textbox').first();
    await name.fill('Latin');
    // As a part fetched by itself does while someone types.
    await page.evaluate(() => void window.dispatchEvent(new Event('vite:preloadError')));

    await expect(page.getByText(/typed outside a note or page/)).toBeVisible({ timeout: 15_000 });
    await expect(name).toHaveValue('Latin');
  });

  test('does not say v2 was updated when a file is missed and the release is the same', async ({ site }) => {
    const { page } = site;
    await openNote(site);
    site.lose(/\/(?:QuizCard|StudyAiPanel)-/);

    await page.getByRole('button', { name: 'Quiz me' }).click();
    const notLoaded = page.getByText('The quiz couldn’t load. Check your connection and try again.');
    await expect(notLoaded).toBeVisible({ timeout: 15_000 });
    await expect(crashed(page)).toHaveCount(0);
    await expect(updated(page)).toHaveCount(0);

    site.lose();
    await page.getByRole('button', { name: 'Quiz me' }).click();
    await expect(page.getByRole('dialog', { name: 'Nothing to quiz on' })).toBeVisible({ timeout: 15_000 });
    // Sooner than a message goes by itself.
    await expect(notLoaded).toHaveCount(0, { timeout: 2_000 });
  });

  for (const [name, file] of [
    ['the script of the app', /\/index-[^/]*\.js$/],
    ['the style of the app', /\/index-[^/]*\.css$/],
    ['the storage worker', /\/worker-[^/]*\.js$/],
    ['the code of the database', /\.wasm$/],
  ] as const) {
    test(`loads the new release by itself when ${name} is gone as the page opens`, async ({ site, built }) => {
      const { origin, page } = site;
      const [before, later] = [await built(production.mode), await built(production.mode, true)];
      const script = await openNote(site);
      // The release goes out between the page and the file. A page the browser kept from before it is the same.
      site.deploy(before);
      site.lose(file, () => site.deploy(later));
      await page.goto(`${origin}/notes?fresh`);

      await expect(page.getByRole('link', { name: note.title }).first()).toBeVisible({ timeout: 45_000 });
      await expect.poll(() => scriptOf(page).catch(() => script), { timeout: 15_000 }).not.toBe(script);
      expectWithinPolicy(site);
    });

    // Without only its style, v2 still opens.
    if (name === 'the style of the app') continue;

    test(`says what happened, and tries again when asked, when ${name} cannot be fetched at all`, async ({ site }) => {
      const { origin, page } = site;
      await openNote(site);
      site.lose(file);
      let loads = 0;
      page.on('load', () => loads++);
      await page.goto(`${origin}/notes?fresh`);

      await expect(page.getByRole('heading', { name: /^Memory Lab couldn’t/ })).toBeVisible({ timeout: 45_000 });
      await page.waitForTimeout(3000);
      expect(loads).toBeLessThanOrEqual(2);
      site.lose();
      await page.getByRole('button', { name: 'Try again' }).click();

      await expect(page.getByRole('link', { name: note.title }).first()).toBeVisible({ timeout: 45_000 });
      expectWithinPolicy(site);
    });
  }
});
