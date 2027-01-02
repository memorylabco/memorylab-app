import type { BrowserContext } from '@playwright/test';
import { createServer } from 'node:http';
import { contentApiPort } from './addresses';

// The web app calls this content API whenever it is served from localhost.
const webContentApi = 'http://localhost:7072/api';

const base64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
let issued = 0;

// Firebase's client reads an ID token's claims, and checks no signature.
function firebaseToken(email: string) {
  const now = Math.floor(Date.now() / 1000);
  const claims = { sub: `uid-${email}`, user_id: `uid-${email}`, email, iat: now, exp: now + 3600, jti: ++issued };
  return `${base64({ alg: 'none' })}.${base64(claims)}.`;
}

const emailIn = (token: string): string => JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString()).email;

/** Answers the sign-in page's requests to Firebase and the content API. Google signs everyone in as `email`. */
export async function answerWebApp(context: BrowserContext, email: string) {
  await context.route(`${webContentApi}/**`, (route) => {
    const url = new URL(route.request().url());
    if (url.pathname !== '/api/google/authenticate/start') return route.fulfill({ status: 503 });
    return route.fulfill({ status: 302, headers: { Location: `${url.searchParams.get('state')}#customToken=custom` } });
  });
  await context.route('https://identitytoolkit.googleapis.com/**', (route) => {
    if (route.request().url().includes('accounts:signInWithCustomToken')) {
      return route.fulfill({ json: { idToken: firebaseToken(email), refreshToken: 'web-refresh', expiresIn: '3600' } });
    }
    return route.fulfill({ json: { users: [{ localId: `uid-${email}`, email, emailVerified: true }] } });
  });
  await context.route('https://securetoken.googleapis.com/**', (route) =>
    route.fulfill({
      json: { access_token: firebaseToken(email), refresh_token: 'web-refresh', expires_in: '3600' },
    }),
  );
}

/** The content API the extension calls. It lets in only the extension's own origin, as Azure is set to. */
export async function startContentApi(extensionOrigin: string) {
  const refreshTokens = new Map<string, string>();
  const requests: string[] = [];
  const server = createServer(async (request, response) => {
    const answer = (status: number, body?: object) => response.writeHead(status).end(body && JSON.stringify(body));
    if (request.headers.origin === extensionOrigin) {
      response.setHeader('Access-Control-Allow-Origin', extensionOrigin);
      response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    }
    if (request.method === 'OPTIONS') return answer(204);
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    const path = `${request.method} ${request.url}`;
    requests.push(path);
    const session = (email: string) => {
      const refreshToken = `refresh-${++issued}`;
      refreshTokens.set(refreshToken, email);
      return { token: firebaseToken(email), refreshToken, expiresIn: 3600 };
    };
    if (path === 'POST /api/authenticate/exchange-token') {
      const email = emailIn(body.firebaseToken);
      return answer(200, { user: { id: 'u1', email }, ...session(email) });
    }
    if (path === 'POST /api/authenticate/refresh') {
      const email = refreshTokens.get(body.refreshToken);
      return email ? answer(200, session(email)) : answer(401, { error: 'Invalid or expired refresh token' });
    }
    answer(404);
  });
  await new Promise<void>((resolve) => server.listen(contentApiPort, 'localhost', resolve));
  return { requests, close: () => new Promise((resolve) => server.close(resolve)) };
}
