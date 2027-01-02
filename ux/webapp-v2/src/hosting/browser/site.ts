import { expect, test as base, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer as createHttpServer, type IncomingMessage, type OutgoingHttpHeaders, type Server } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { connect, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, type Plugin } from 'vite';
import { startContentApi, type ContentApi } from '../../storage/browser/contentApi';
import { profileDir } from '../../storage/browser/fixtures';
import { pageAnswerMs } from '../../test/pageAnswer';

const appRoot = fileURLToPath(new URL('../../..', import.meta.url));
const reportPath = '/test-csp-report';
/** A page at the web app's address that isn't the app. */
export const otherPage = '/test-other-page';

type Reply = { status: number; headers?: OutgoingHttpHeaders; body?: string | Buffer; unfinished?: boolean };
type Request = { method: string; url: URL; headers: IncomingMessage['headers']; body: Buffer };
type Host = (request: Request) => Reply | Promise<Reply>;

/** A build of v2 for one place it is deployed, and the hosts it is served from and talks to there. */
export type Environment = { mode: string; webHost: string; apiHost: string };

export const production: Environment = { mode: 'production', webHost: 'memorylab.co', apiHost: 'sync.memorylab.co' };
export const staging: Environment = { mode: 'staging', webHost: 'staging.memorylab.co', apiHost: 'sync.staging.memorylab.co' };

type StaticWebAppConfig = {
  globalHeaders?: Record<string, string>;
  navigationFallback?: { rewrite: string; exclude?: string[] };
  routes?: { route: string; headers?: Record<string, string> }[];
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
    const route = config.routes?.find(({ route }) => matches(route, url.pathname));
    return { status: 200, headers: { ...headers, 'Content-Type': type, ...route?.headers }, body: readFileSync(served) };
  };
}

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
const json = (body: unknown, status = 200): Reply => ({
  status,
  headers: { ...cors, 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});
const base64url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** The code in the sign-in link Firebase's email brings. */
export const emailCode = 'email-code';

/** Firebase's sign-in services, accepting the one custom token the content API hands out or an email link, and refreshing its ID token. */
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
  const account = { disabled: false, expiresIn: '3600', answerAfterMs: 0, stallNext: false };
  const answering =
    (answer: Host): Host =>
    async (request) => {
      if (request.method === 'OPTIONS') return { status: 204, headers: cors };
      await new Promise((resolve) => setTimeout(resolve, account.answerAfterMs));
      if (account.stallNext) {
        account.stallNext = false;
        return { ...json({}), body: '{', unfinished: true };
      }
      return account.disabled ? json({ error: { message: 'USER_DISABLED' } }, 400) : answer(request);
    };

  const identityToolkit = answering(({ url, body }) => {
    const sent = JSON.parse(body.toString() || '{}');
    if (url.pathname === '/v1/accounts:signInWithCustomToken' && sent.token === customToken) {
      return json({ idToken: first, refreshToken: 'refresh', expiresIn: account.expiresIn, isNewUser: false });
    }
    if (url.pathname === '/v1/accounts:signInWithEmailLink' && sent.email === email && sent.oobCode === emailCode) {
      return json({ idToken: first, refreshToken: 'refresh', expiresIn: '3600', localId: userId, email, isNewUser: false });
    }
    if (url.pathname === '/v1/accounts:lookup' && [first, refreshed].includes(sent.idToken)) {
      return json({ users: [{ localId: userId, email, emailVerified: true, createdAt: '1000', lastLoginAt: '1000' }] });
    }
    return json({ error: { message: 'INVALID_CUSTOM_TOKEN' } }, 400);
  });
  const secureToken = answering(({ url, body }) => {
    const sent = new URLSearchParams(body.toString());
    if (url.pathname === '/v1/token' && sent.get('grant_type') === 'refresh_token' && sent.get('refresh_token') === 'refresh') {
      return json({ access_token: refreshed, refresh_token: 'refresh', expires_in: account.expiresIn });
    }
    return json({ error: { message: 'INVALID_REFRESH_TOKEN' } }, 400);
  });
  return { identityToolkit, secureToken, account, email, first, refreshed };
}

export const connectorPage = '/api/oauth/sign-in/AAAAAAAA_AAAAAAA-AAAAA';

/**
 * The content API: Google's sign-in hands back a custom token, the connector's sign-in page is a page of its own, and
 * sync goes to the test's content API.
 */
function contentApi(api: ContentApi, customToken: string, registered: string[]): Host {
  return async ({ method, url, headers, body }) => {
    if (url.pathname === '/api/google/authenticate/start') {
      return { status: 302, headers: { Location: `${url.searchParams.get('state')}#customToken=${customToken}` } };
    }
    if (url.pathname === '/api/authenticate') {
      if (method === 'OPTIONS') return { status: 204, headers: cors };
      registered.push(JSON.parse(body.toString()).firebaseToken);
      return json({});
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

/**
 * Every HTTPS address the browser asks for, answered on this machine. The browser reaches them through a proxy that
 * sends each to one local server, so the page and its workers alike stay off the network.
 */
async function fakeInternet(hosts: Record<string, Host>, certificate: { key: string; cert: string }, unexpected: string[]) {
  let closing = false;
  let down = false;
  let silent = false;
  const https = createHttpsServer(certificate, async (req, res) => {
    if (silent) return;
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
    if (reply.unfinished) res.write(reply.body);
    else res.end(reply.body);
  });
  const proxy = createHttpServer((req, res) => {
    unexpected.push(req.url ?? '');
    res.writeHead(404).end();
  });
  // Node no longer counts a tunnel as the proxy's connection, and the proxy closes only once every tunnel has.
  const tunnels = new Set<() => void>();
  proxy.on('connect', (_req, client, head) => {
    if (down) return client.destroy();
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
    setDown(next: boolean) {
      down = next;
      if (down) for (const end of tunnels) end();
    },
    setSilent(next: boolean) {
      silent = next;
      for (const end of tunnels) end();
    },
    close: () => {
      closing = true;
      for (const end of tunnels) end();
      return Promise.all([close(https), close(proxy)]);
    },
  };
}

export type Site = {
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
  /** Answers these paths from another build, as while a deployment is still reaching every server, until `mix()`. */
  mix: (paths?: RegExp, from?: string) => void;
  /** Cuts the browser off from every address, or connects it again. */
  setOffline: (offline: boolean) => void;
  /** Takes every connection and answers nothing on it, as Wi-Fi with no internet can, or moves to a network that answers. */
  setSilent: (silent: boolean) => void;
  /**
   * The signed-in user's account at Firebase, how many seconds its next ID tokens last, how long Firebase takes to
   * answer, and whether its next answer stops part-way, with the connection left open.
   */
  account: { disabled: boolean; expiresIn: string; answerAfterMs: number; stallNext: boolean };
  /** How the web app's address answers a request for a page from now on. `cut short` stops part-way through the page. */
  answerPages: (how: 'served' | 'failing' | 'never' | 'cut short') => void;
  /** Every path asked of the web app's address since the last `deploy`. */
  asked: () => string[];
  /** The ID token of each email-link sign-in the content API was told of. */
  registered: string[];
  api: ContentApi;
  /** The signed-in user's email address. */
  email: string;
  tokens: { first: string; refreshed: string };
  violations: unknown[];
  unexpected: string[];
};

/** What sets a build of v2 apart from the one this commit ships. */
type Release = {
  /** A later release: one whose code has changed, or one that also changes the database. */
  later?: 'code' | 'database';
  /** What VITE_SERVICE_WORKER says, in place of what this commit's .env file does. */
  serviceWorker?: 'on' | 'off';
  /** Puts a service worker in place of the build's that answers every request with an error. */
  broken?: boolean;
  /** Makes its storage worker slow to delete what the service worker keeps. */
  slowToForget?: boolean;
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

/** Changes the app's own script, and so the name of every part that imports it. */
const laterCode: Plugin = {
  name: 'later-code',
  transform: (code, id) => (id.endsWith('/webapp-v2/src/main.tsx') ? `${code}\nwindow.laterRelease = true;` : undefined),
};

// Longer than the service worker takes to keep a release here.
const slowDelete: Plugin = {
  name: 'slow-delete',
  transform: (code, id) =>
    id.endsWith('/src/storage/worker.ts')
      ? `${code}
        const deleteNow = Cache.prototype.delete;
        Cache.prototype.delete = async function (...args) {
          await new Promise((resolve) => setTimeout(resolve, 4000));
          return deleteNow.apply(this, args);
        };`
      : undefined,
};

const brokenWorker = `
  addEventListener('install', () => skipWaiting());
  addEventListener('fetch', (event) => event.respondWith(new Response('Broken', { status: 500 })));
`;

async function buildRelease(mode: string, { later, serviceWorker, broken, slowToForget }: Release) {
  const outDir = await mkdtemp(join(tmpdir(), `webapp-v2-${mode}-`));
  const envDir = await mkdtemp(join(tmpdir(), 'webapp-v2-env-'));
  const env = `.env.${mode}`;
  await cp(join(appRoot, env), join(envDir, env));
  if (serviceWorker) {
    await writeFile(join(envDir, env), readFileSync(join(envDir, env), 'utf8').replace(/^VITE_SERVICE_WORKER=.*$/m, `VITE_SERVICE_WORKER=${serviceWorker}`));
  }
  const plugins = later ? [laterCode, ...(later === 'database' ? [laterMigration] : []), ...(slowToForget ? [slowDelete] : [])] : [];
  await build({ root: appRoot, envDir, mode, logLevel: 'error', plugins, worker: { plugins: () => plugins }, build: { outDir, emptyOutDir: true } });
  if (broken) await writeFile(join(outDir, 'sw.js'), brokenWorker);
  await rm(envDir, { recursive: true });
  return outDir;
}

export const test = base.extend<
  { environment: Environment; onboarded: boolean; serviceWorker: Release['serviceWorker']; site: Site },
  {
    release: (mode: string, release?: Release) => Promise<string>;
    built: (mode: string, later?: boolean) => Promise<string>;
    certificate: { key: string; cert: string };
  }
>({
  environment: [production, { option: true }],
  // Completed, so the app opens without onboarding.
  onboarded: [true, { option: true }],
  // What the release first served says, in place of what this commit's .env file does.
  serviceWorker: [undefined, { option: true }],
  // Each worker builds a release once, when its tests first ask for it.
  release: [
    async ({}, use) => {
      const builds = new Map<string, Promise<string>>();
      await use((mode, release = {}) => {
        const name = JSON.stringify([mode, release.later, release.serviceWorker, release.broken, release.slowToForget]);
        if (!builds.has(name)) builds.set(name, buildRelease(mode, release));
        return builds.get(name)!;
      });
      for (const outDir of builds.values()) await rm(await outDir, { recursive: true, force: true });
    },
    { scope: 'worker' },
  ],
  built: [({ release }, use) => use((mode, later) => release(mode, later ? { later: 'database' } : {})), { scope: 'worker' }],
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
    async ({ browserName, playwright, environment, onboarded, serviceWorker, release, certificate }, use, testInfo) => {
      let dist = await release(environment.mode, { serviceWorker });
      let asked = dist;
      let paths: string[] = [];
      let mixed: { paths: RegExp; from: string } | undefined;
      let pages: Parameters<Site['answerPages']>[0] = 'served';
      let lost: RegExp | undefined;
      let onceLost: (() => void) | undefined;
      let ranOnce = false;
      let answerLostAfter: Promise<void> | undefined;
      const violations: unknown[] = [];
      const unexpected: string[] = [];
      const registered: string[] = [];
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
            const { pathname } = request.url;
            paths.push(pathname);
            // A page fetched through the service worker isn't marked as a document, but still asks for HTML.
            if (request.headers.accept?.includes('text/html')) await new Promise((resolve) => setTimeout(resolve, pageAnswerMs));
            if (pages !== 'served' && !/^\/(assets\/|sw\.js$|index\.html$)/.test(pathname)) {
              if (pages === 'never') await new Promise(() => {});
              if (pages === 'cut short') return { status: 200, headers: { 'Content-Type': 'text/html', 'X-Content-Type-Options': 'nosniff' }, body: readFileSync(join(dist, 'index.html')).subarray(0, 2000), unfinished: true };
              return { status: 503, headers: { 'Content-Type': 'text/html' }, body: 'Unavailable' };
            }
            if (request.headers['sec-fetch-dest'] === 'document' && ranOnce) lost = undefined;
            if (lost?.test(pathname)) {
              if (!ranOnce) onceLost?.();
              ranOnce = !!onceLost;
              await answerLostAfter;
              return { status: 404, headers: { 'Content-Type': 'text/html' }, body: 'Not found' };
            }
            const from = mixed?.paths.test(pathname) ? mixed.from : request.headers['sec-fetch-dest'] === 'empty' ? asked : dist;
            const reply = await staticWebApp(from, violations)(request);
            // Playwright's WebKit, unlike Safari, sometimes never finishes opening or leaving a page sent with this header.
            if (browserName === 'webkit' && request.headers['sec-fetch-dest'] === 'document') delete reply.headers?.['Cross-Origin-Opener-Policy'];
            return reply;
          },
          [environment.apiHost]: contentApi(api, customToken, registered),
          'identitytoolkit.googleapis.com': auth.identityToolkit,
          'securetoken.googleapis.com': auth.secureToken,
        },
        certificate,
        unexpected,
      );
      // WebKit keeps no origin private file system for a context without a profile on disk.
      const context: BrowserContext = await playwright[browserName].launchPersistentContext(profileDir(testInfo), {
        proxy: { server: internet.proxy },
        ignoreHTTPSErrors: true,
        // Chromium otherwise still refuses a service worker from an address whose certificate it doesn't trust.
        args: browserName === 'chromium' ? ['--ignore-certificate-errors'] : [],
      });
      const page = context.pages()[0] ?? (await context.newPage());
      // A database a later release changed in one test would otherwise be there in the next, in Playwright's WebKit.
      await page.goto(`https://${environment.webHost}/staticwebapp.config.json`);
      await page.evaluate(async () => {
        const root = await navigator.storage.getDirectory();
        const names: string[] = [];
        for await (const name of (root as unknown as { keys(): AsyncIterable<string> }).keys()) names.push(name);
        for (const name of names) await root.removeEntry(name, { recursive: true });
        for (const registration of await navigator.serviceWorker.getRegistrations()) await registration.unregister();
        for (const name of await caches.keys()) await caches.delete(name);
      });
      const lose: Site['lose'] = (paths, then, answerAfter) => void ([lost, onceLost, ranOnce, answerLostAfter] = [paths, then, false, answerAfter]);
      const deploy = (next: string, nextAsked = next) => void ([dist, asked, paths] = [next, nextAsked, []]);
      await use({
        origin: `https://${environment.webHost}`,
        page,
        context,
        deploy,
        workerFetched: () => paths.some((path) => /^\/assets\/worker-[^/]*\.js$/.test(path)),
        lose,
        mix: (paths, from) => void (mixed = paths && from ? { paths, from } : undefined),
        setOffline: internet.setDown,
        setSilent: internet.setSilent,
        account: auth.account,
        answerPages: (how) => void (pages = how),
        asked: () => paths,
        registered,
        api,
        email: auth.email,
        tokens: auth,
        violations,
        unexpected,
      });
      await context.close();
      await internet.close();
      await api.close();
    },
    // The first test in a worker to ask for a mode builds v2 for it.
    { timeout: 180_000 },
  ],
});

export async function signInWithGoogle({ origin, page }: Site) {
  expect((await page.goto(`${origin}/login`))?.status()).toBe(200);
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });
}

export const openAllNotes = (page: Page) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /All notes/ }).click();

export function expectWithinPolicy(site: Site) {
  expect(site.violations).toEqual([]);
  expect(site.unexpected).toEqual([]);
}

export const note = { id: 'from-phone', title: 'From the phone' };
