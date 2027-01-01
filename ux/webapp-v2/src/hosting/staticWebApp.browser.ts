import { expect, test as base, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer as createHttpServer, type IncomingMessage, type OutgoingHttpHeaders, type Server } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { connect, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, type Plugin } from 'vite';
import { startContentApi, type ContentApi } from '../storage/browser/contentApi';
import { profileDir } from '../storage/browser/fixtures';

const appRoot = fileURLToPath(new URL('../..', import.meta.url));
const reportPath = '/test-csp-report';
/** A page at the web app's address that isn't the app. */
const otherPage = '/test-other-page';

type Reply = { status: number; headers?: OutgoingHttpHeaders; body?: string | Buffer };
type Request = { method: string; url: URL; headers: IncomingMessage['headers']; body: Buffer };
type Host = (request: Request) => Reply | Promise<Reply>;

/** A build of v2 for one place it is deployed, and the hosts it is served from and talks to there. */
type Environment = { mode: string; webHost: string; apiHost: string };

const production: Environment = { mode: 'production', webHost: 'memorylab.co', apiHost: 'sync.memorylab.co' };
const staging: Environment = { mode: 'staging', webHost: 'staging.memorylab.co', apiHost: 'sync.staging.memorylab.co' };

type StaticWebAppConfig = {
  globalHeaders?: Record<string, string>;
  navigationFallback?: { rewrite: string; exclude?: string[] };
};

const types: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
};

const matches = (pattern: string, path: string) =>
  new RegExp(`^${pattern.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`).test(path);

/**
 * Static Web Apps at the web app's address, serving a build as the staticwebapp.config.json in it tells it to. Its
 * content security policy also reports to the test, so a violation in a worker is seen too.
 */
function staticWebApp(dist: string, violations: unknown[]): Host {
  const configFile = join(dist, 'staticwebapp.config.json');
  const config: StaticWebAppConfig = existsSync(configFile) ? JSON.parse(readFileSync(configFile, 'utf8')) : {};
  const headers: OutgoingHttpHeaders = { ...config.globalHeaders };
  const policy = Object.keys(headers).find((name) => name.toLowerCase() === 'content-security-policy');
  if (policy) headers[policy] = `${headers[policy]}; report-uri ${reportPath}`;

  const file = (path: string) => {
    const full = join(dist, decodeURIComponent(path));
    return full.startsWith(dist) && existsSync(full) && statSync(full).isFile() ? full : null;
  };

  return ({ url, body }) => {
    if (url.pathname === reportPath) {
      violations.push(JSON.parse(body.toString()));
      return { status: 204 };
    }
    if (url.pathname === otherPage) return { status: 200, headers: { 'Content-Type': 'text/html' }, body: '<!doctype html><h1>Another page</h1>' };
    const fallback = config.navigationFallback;
    const served =
      file(url.pathname) ??
      (fallback && !fallback.exclude?.some((pattern) => matches(pattern, url.pathname)) ? file(fallback.rewrite) : null);
    if (!served) return { status: 404, headers, body: 'Not found' };
    const type = types[extname(served)] ?? 'application/octet-stream';
    return { status: 200, headers: { ...headers, 'Content-Type': type }, body: readFileSync(served) };
  };
}

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
const json = (body: unknown, status = 200): Reply => ({
  status,
  headers: { ...cors, 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});
const base64url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** Firebase's sign-in services, accepting the one custom token the content API hands out and refreshing its ID token. */
function firebase(customToken: string, userId: string) {
  const now = Math.floor(Date.now() / 1000);
  const email = `${userId}@example.com`;
  const idToken = (n: number) =>
    [
      base64url({ alg: 'RS256', typ: 'JWT' }),
      base64url({ sub: userId, user_id: userId, email, iat: now, exp: now + 3600, auth_time: now, n }),
      'signature',
    ].join('.');
  const [first, refreshed] = [idToken(1), idToken(2)];

  const identityToolkit: Host = ({ method, url, body }) => {
    if (method === 'OPTIONS') return { status: 204, headers: cors };
    const sent = JSON.parse(body.toString() || '{}');
    if (url.pathname === '/v1/accounts:signInWithCustomToken' && sent.token === customToken) {
      return json({ idToken: first, refreshToken: 'refresh', expiresIn: '3600', isNewUser: false });
    }
    if (url.pathname === '/v1/accounts:lookup' && [first, refreshed].includes(sent.idToken)) {
      return json({ users: [{ localId: userId, email, emailVerified: true, createdAt: '1000', lastLoginAt: '1000' }] });
    }
    return json({ error: { message: 'INVALID_CUSTOM_TOKEN' } }, 400);
  };
  const secureToken: Host = ({ method, url, body }) => {
    if (method === 'OPTIONS') return { status: 204, headers: cors };
    const sent = new URLSearchParams(body.toString());
    if (url.pathname === '/v1/token' && sent.get('grant_type') === 'refresh_token' && sent.get('refresh_token') === 'refresh') {
      return json({ access_token: refreshed, refresh_token: 'refresh', expires_in: '3600' });
    }
    return json({ error: { message: 'INVALID_REFRESH_TOKEN' } }, 400);
  };
  return { identityToolkit, secureToken, first, refreshed };
}

const connectorPage = '/api/oauth/sign-in/AAAAAAAA_AAAAAAA-AAAAA';

/**
 * The content API: Google's sign-in hands back a custom token, the connector's sign-in page is a page of its own, and
 * sync goes to the test's content API.
 */
function contentApi(api: ContentApi, customToken: string): Host {
  return async ({ method, url, headers, body }) => {
    if (url.pathname === '/api/google/authenticate/start') {
      return { status: 302, headers: { Location: `${url.searchParams.get('state')}#customToken=${customToken}` } };
    }
    if (url.pathname === connectorPage) {
      return { status: 200, headers: { 'Content-Type': 'text/html' }, body: '<!doctype html><h1>Connect to Memory Lab</h1>' };
    }
    const response = await fetch(`${api.url}${url.pathname.replace(/^\/api/, '')}`, {
      method,
      headers: Object.entries(headers).flatMap(([name, value]) =>
        typeof value === 'string' && name !== 'host' ? [[name, value]] : [],
      ),
      body: method === 'GET' || method === 'OPTIONS' ? undefined : body.toString(),
    });
    return { status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) };
  };
}

// Firebase readies its sign-in popup as the page opens in Safari and on phones: Google's script opens an iframe on the
// auth domain, and the page waits for it.
const gapi = `
  window.gapi = {
    load: (module, { callback }) => callback(),
    iframes: {
      CROSS_ORIGIN_IFRAMES_FILTER: () => true,
      getContext: () => ({
        open(options, ready) {
          const frame = document.createElement('iframe');
          frame.src = options.url;
          options.where.appendChild(frame);
          return ready({ restyle: async () => {}, ping: async () => {}, register: () => {} });
        },
      }),
    },
  };
  window[new URL(document.currentScript.src).searchParams.get('onload')]();
`;

const googleScript: Host = ({ url }) =>
  url.pathname === '/js/api.js' ? { status: 200, headers: { 'Content-Type': 'text/javascript' }, body: gapi } : { status: 404 };

const authDomain: Host = ({ url }) =>
  url.pathname === '/__/auth/iframe' ? { status: 200, headers: { 'Content-Type': 'text/html' }, body: '<!doctype html>' } : { status: 404 };

/**
 * Every HTTPS address the browser asks for, answered on this machine. The browser reaches them through a proxy that
 * sends each to one local server, so the page and its workers alike stay off the network.
 */
async function fakeInternet(hosts: Record<string, Host>, certificate: { key: string; cert: string }, unexpected: string[]) {
  let closing = false;
  const https = createHttpsServer(certificate, async (req, res) => {
    const chunks: Buffer[] = [];
    try {
      for await (const chunk of req) chunks.push(chunk as Buffer);
    } catch (error) {
      // A page that is left cuts off what it was sending.
      if (req.destroyed) return;
      throw error;
    }
    const url = new URL(req.url ?? '/', `https://${req.headers.host}`);
    const host = hosts[url.hostname];
    if (!host) unexpected.push(url.href);
    const request = { method: req.method ?? 'GET', url, headers: req.headers, body: Buffer.concat(chunks) };
    // A page's last sync can be cut off as its test ends, and would fail the next one.
    const reply: Reply = await Promise.resolve<Reply>(host ? host(request) : { status: 404 }).catch((error: unknown) => {
      if (closing) return { status: 502 };
      throw error;
    });
    res.writeHead(reply.status, reply.headers);
    res.end(reply.body);
  });
  const proxy = createHttpServer((req, res) => {
    unexpected.push(req.url ?? '');
    res.writeHead(404).end();
  });
  // Node no longer counts a tunnel as the proxy's connection, and the proxy closes only once every tunnel has.
  const tunnels = new Set<() => void>();
  proxy.on('connect', (_req, client, head) => {
    const { port } = https.address() as AddressInfo;
    const server = connect(port, '127.0.0.1', () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      server.write(head);
      server.pipe(client).pipe(server);
    });
    const end = () => {
      server.destroy();
      client.destroy();
      tunnels.delete(end);
    };
    tunnels.add(end);
    server.on('error', end);
    client.on('error', end);
    client.on('close', end);
  });
  const listen = (server: Server) => new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  await Promise.all([listen(https), listen(proxy)]);
  const close = (server: Server) => {
    server.closeAllConnections();
    return new Promise<void>((resolve) => server.close(() => resolve()));
  };
  return {
    proxy: `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`,
    close: () => {
      closing = true;
      for (const end of tunnels) end();
      return Promise.all([close(https), close(proxy)]);
    },
  };
}

type Site = {
  origin: string;
  page: Page;
  context: BrowserContext;
  /**
   * Serves this build at the web app's address from now on, as a deployment does. While one is still reaching every
   * server, a script asking for the page can get another build, `asked`.
   */
  deploy: (dist: string, asked?: string) => void;
  /** Whether a page has fetched its storage worker since the last `deploy`, which takes the build before it away. */
  workerFetched: () => boolean;
  /**
   * Answers these paths as if a new release had taken their files away, until `lose()`. Given `then`, it runs as the
   * first is lost, and they come back when the page next loads. `answerAfter` holds the answers back.
   */
  lose: (paths?: RegExp, then?: () => void, answerAfter?: Promise<void>) => void;
  api: ContentApi;
  tokens: { first: string; refreshed: string };
  violations: unknown[];
  unexpected: string[];
};

/** Adds a migration after the app's last, as a later release that changes the database does. */
const laterMigration: Plugin = {
  name: 'later-migration',
  transform(code, id) {
    if (!id.endsWith('/storage/drizzle/migrations.ts')) return undefined;
    return `${code.replace('export default', 'const migrations =')}
      migrations.journal.entries.push({ idx: migrations.journal.entries.length, when: 4102444800000, tag: 'later', breakpoints: true });
      migrations.migrations['m' + String(migrations.journal.entries.length - 1).padStart(4, '0')] = 'CREATE TABLE later (id text);';
      export default migrations;`;
  },
};

const test = base.extend<
  { environment: Environment; onboarded: boolean; site: Site },
  { built: (mode: string, later?: boolean) => Promise<string>; certificate: { key: string; cert: string } }
>({
  environment: [production, { option: true }],
  // Completed, so the app opens without onboarding.
  onboarded: [true, { option: true }],
  // Each worker builds v2 once for each mode its tests ask for, and once for each mode's later release.
  built: [
    async ({}, use) => {
      const builds = new Map<string, Promise<string>>();
      await use((mode, later = false) => {
        const name = later ? `${mode}-later` : mode;
        if (!builds.has(name)) {
          builds.set(
            name,
            mkdtemp(join(tmpdir(), `webapp-v2-${name}-`)).then(async (outDir) => {
              const plugins = later ? [laterMigration] : [];
              await build({
                root: appRoot,
                mode,
                logLevel: 'error',
                plugins,
                worker: { plugins: () => plugins },
                build: { outDir, emptyOutDir: true },
              });
              return outDir;
            }),
          );
        }
        return builds.get(name)!;
      });
      for (const outDir of builds.values()) await rm(await outDir, { recursive: true, force: true });
    },
    { scope: 'worker' },
  ],
  certificate: [
    async ({}, use) => {
      const dir = await mkdtemp(join(tmpdir(), 'webapp-v2-cert-'));
      const [key, cert] = [join(dir, 'key.pem'), join(dir, 'cert.pem')];
      execFileSync(
        'openssl',
        ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=memorylab.co'],
        { stdio: 'ignore' },
      );
      await use({ key: readFileSync(key, 'utf8'), cert: readFileSync(cert, 'utf8') });
      await rm(dir, { recursive: true, force: true });
    },
    { scope: 'worker' },
  ],
  site: [
    async ({ browserName, playwright, environment, onboarded, built, certificate }, use, testInfo) => {
      let dist = await built(environment.mode);
      let asked = dist;
      let workerFetched = false;
      let lost: RegExp | undefined;
      let onceLost: (() => void) | undefined;
      let ranOnce = false;
      let answerLostAfter: Promise<void> | undefined;
      const violations: unknown[] = [];
      const unexpected: string[] = [];
      // Playwright's WebKit keeps the origin private file system across runs, so each test signs in a user new to it.
      const userId = `alice-${Date.now()}`;
      const api = await startContentApi({ userId });
      api.server.save({ id: `settings-${userId}`, contentType: 'settings', onboardingCompleted: onboarded });
      const customToken = `custom-token-${userId}`;
      const auth = firebase(customToken, userId);
      api.accept(auth.first);
      const internet = await fakeInternet(
        {
          [environment.webHost]: async (request) => {
            if (request.headers['sec-fetch-dest'] === 'document' && ranOnce) lost = undefined;
            if (lost?.test(request.url.pathname)) {
              if (!ranOnce) onceLost?.();
              ranOnce = !!onceLost;
              await answerLostAfter;
              return { status: 404, headers: { 'Content-Type': 'text/html' }, body: 'Not found' };
            }
            workerFetched ||= /^\/assets\/worker-[^/]*\.js$/.test(request.url.pathname);
            return staticWebApp(request.headers['sec-fetch-dest'] === 'empty' ? asked : dist, violations)(request);
          },
          [environment.apiHost]: contentApi(api, customToken),
          'identitytoolkit.googleapis.com': auth.identityToolkit,
          'securetoken.googleapis.com': auth.secureToken,
          'apis.google.com': googleScript,
          'auth.memorylab.co': authDomain,
        },
        certificate,
        unexpected,
      );
      // WebKit keeps no origin private file system for a context without a profile on disk.
      const context: BrowserContext = await playwright[browserName].launchPersistentContext(profileDir(testInfo), {
        proxy: { server: internet.proxy },
        ignoreHTTPSErrors: true,
      });
      const page = context.pages()[0] ?? (await context.newPage());
      // A database a later release changed in one test would otherwise be there in the next, in Playwright's WebKit.
      await page.goto(`https://${environment.webHost}/staticwebapp.config.json`);
      await page.evaluate(async () => {
        const root = await navigator.storage.getDirectory();
        const names: string[] = [];
        for await (const name of (root as unknown as { keys(): AsyncIterable<string> }).keys()) names.push(name);
        for (const name of names) await root.removeEntry(name, { recursive: true });
      });
      const lose: Site['lose'] = (paths, then, answerAfter) => void ([lost, onceLost, ranOnce, answerLostAfter] = [paths, then, false, answerAfter]);
      const deploy = (next: string, nextAsked = next) => void ([dist, asked, workerFetched] = [next, nextAsked, false]);
      await use({ origin: `https://${environment.webHost}`, page, context, deploy, workerFetched: () => workerFetched, lose, api, tokens: auth, violations, unexpected });
      await context.close();
      await internet.close();
      await api.close();
    },
    // The first test in a worker to ask for a mode builds v2 for it.
    { timeout: 180_000 },
  ],
});

async function signInWithGoogle({ origin, page }: Site) {
  expect((await page.goto(`${origin}/login`))?.status()).toBe(200);
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });
}

const openAllNotes = (page: Page) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /All notes/ }).click();

function expectWithinPolicy(site: Site) {
  expect(site.violations).toEqual([]);
  expect(site.unexpected).toEqual([]);
}

const note = { id: 'from-phone', title: 'From the phone' };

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

  const response = await page.goto(`${origin}/notes/${note.id}`);

  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue(note.title, { timeout: 15_000 });
  expect(response?.headers()['cross-origin-opener-policy']).toBe('same-origin-allow-popups');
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
