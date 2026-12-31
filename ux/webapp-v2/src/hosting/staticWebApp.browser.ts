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
import { build } from 'vite';
import { startContentApi, type ContentApi } from '../storage/browser/contentApi';
import { profileDir } from '../storage/browser/fixtures';

const appRoot = fileURLToPath(new URL('../..', import.meta.url));
const reportPath = '/test-csp-report';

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
  const https = createHttpsServer(certificate, async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const url = new URL(req.url ?? '/', `https://${req.headers.host}`);
    const host = hosts[url.hostname];
    if (!host) unexpected.push(url.href);
    const request = { method: req.method ?? 'GET', url, headers: req.headers, body: Buffer.concat(chunks) };
    const reply = host ? await host(request) : { status: 404 };
    res.writeHead(reply.status, reply.headers);
    res.end(reply.body);
  });
  const proxy = createHttpServer((req, res) => {
    unexpected.push(req.url ?? '');
    res.writeHead(404).end();
  });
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
    };
    server.on('error', end);
    client.on('error', end);
  });
  const listen = (server: Server) => new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  await Promise.all([listen(https), listen(proxy)]);
  const close = (server: Server) => {
    server.closeAllConnections();
    return new Promise<void>((resolve) => server.close(() => resolve()));
  };
  return {
    proxy: `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`,
    close: () => Promise.all([close(https), close(proxy)]),
  };
}

type Site = {
  origin: string;
  page: Page;
  api: ContentApi;
  tokens: { first: string; refreshed: string };
  violations: unknown[];
  unexpected: string[];
};

const test = base.extend<
  { environment: Environment; onboarded: boolean; site: Site },
  { built: (mode: string) => Promise<string>; certificate: { key: string; cert: string } }
>({
  environment: [production, { option: true }],
  // Completed, so the app opens without onboarding.
  onboarded: [true, { option: true }],
  // Each worker builds v2 once for each mode its tests ask for.
  built: [
    async ({}, use) => {
      const builds = new Map<string, Promise<string>>();
      await use((mode) => {
        if (!builds.has(mode)) {
          builds.set(
            mode,
            mkdtemp(join(tmpdir(), `webapp-v2-${mode}-`)).then(async (outDir) => {
              await build({ root: appRoot, mode, logLevel: 'error', build: { outDir, emptyOutDir: true } });
              return outDir;
            }),
          );
        }
        return builds.get(mode)!;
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
      const dist = await built(environment.mode);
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
          [environment.webHost]: staticWebApp(dist, violations),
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
      await use({ origin: `https://${environment.webHost}`, page, api, tokens: auth, violations, unexpected });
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
    const before = `https://${production.apiHost}${connectorPage}`;
    await signInWithGoogle(site);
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
