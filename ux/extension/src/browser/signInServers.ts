import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type RequestListener, type Server, type ServerResponse } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import { contentApiPort, firebasePort, webAppUrl } from './addresses';

const base64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
let issued = 0;

// Firebase's client reads an ID token's claims, and checks no signature.
function idTokenFor(email: string) {
  const now = Math.floor(Date.now() / 1000);
  const claims = { sub: `uid-${email}`, user_id: `uid-${email}`, email, iat: now, exp: now + 3600, jti: ++issued };
  return `${base64({ alg: 'none' })}.${base64(claims)}.`;
}

const emailIn = (token: string): string => JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString()).email;

async function bodyOf(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks).toString();
}

// Lets in the given origins alone, as a browser sees it.
function answerAcrossOrigins(request: IncomingMessage, response: ServerResponse, origins: string[]) {
  const { origin } = request.headers;
  if (origin && origins.includes(origin)) {
    response.setHeader('Access-Control-Allow-Origin', origin);
    response.setHeader('Access-Control-Allow-Headers', request.headers['access-control-request-headers'] ?? '');
  }
  if (request.method !== 'OPTIONS') return false;
  response.writeHead(204).end();
  return true;
}

const json = (response: ServerResponse, status: number, body: object) => response.writeHead(status).end(JSON.stringify(body));

const listen = (server: Server, port: number) => new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));

function close(server: Server) {
  server.closeAllConnections();
  return new Promise((resolve) => server.close(resolve));
}

function selfSigned(folder: string) {
  const [key, cert] = [`${folder}/key.pem`, `${folder}/cert.pem`];
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=test', '-keyout', key, '-out', cert], {
    stdio: 'ignore',
  });
  return { key: readFileSync(key), cert: readFileSync(cert) };
}

const note = {
  title: 'Opportunity cost',
  explanation: 'What you give up by choosing.',
  content: '> the next best alternative\n\nWhat you give up by choosing.',
  flashcard: { front: 'What is opportunity cost?', back: 'The next best alternative', hint: '' },
  cloze: null,
  deck: null,
  aiMode: 'autopilot',
};

/** Firebase and the content API, for the web app and the extension. Google signs everyone in as `email`. */
export async function startSignInServers(folder: string, extensionOrigin: string, email: string) {
  const refreshTokens = new Map<string, string>();
  const fromExtension: string[] = [];

  const contentApi: RequestListener = async (request, response) => {
    if (answerAcrossOrigins(request, response, [webAppUrl, extensionOrigin])) return;
    const url = new URL(request.url!, 'http://localhost');
    const path = `${request.method} ${url.pathname}`;
    if (request.headers.origin === extensionOrigin) fromExtension.push(path);
    const session = (account: string) => {
      const refreshToken = `refresh-${++issued}`;
      refreshTokens.set(refreshToken, account);
      return { token: idTokenFor(account), refreshToken, expiresIn: 3600 };
    };
    const body = await bodyOf(request);
    if (path === 'GET /api/google/authenticate/start') {
      return response.writeHead(302, { Location: `${url.searchParams.get('state')}#customToken=custom` }).end();
    }
    if (path === 'POST /api/authenticate/exchange-token') {
      const account = emailIn(JSON.parse(body).firebaseToken);
      return json(response, 200, { user: { id: 'u1', email: account }, ...session(account) });
    }
    if (path === 'POST /api/authenticate/refresh') {
      const account = refreshTokens.get(JSON.parse(body).refreshToken);
      return account ? json(response, 200, session(account)) : json(response, 401, { error: 'Invalid or expired refresh token' });
    }
    const signedIn = request.headers['x-user-auth'] && emailIn(String(request.headers['x-user-auth'])) === email;
    if (path === 'POST /api/ai/selection-note') return json(response, signedIn ? 200 : 401, signedIn ? note : {});
    if (path === 'POST /api/sync/push' && request.headers.origin === extensionOrigin) return json(response, signedIn ? 200 : 401, signedIn ? [] : {});
    json(response, 503, {});
  };

  const firebase: RequestListener = async (request, response) => {
    if (answerAcrossOrigins(request, response, [webAppUrl])) return;
    await bodyOf(request);
    const signedIn = { refreshToken: 'web-refresh', expiresIn: '3600' };
    if (request.url!.startsWith('/v1/accounts:signInWithCustomToken')) return json(response, 200, { idToken: idTokenFor(email), ...signedIn });
    if (request.url!.startsWith('/v1/accounts:lookup')) {
      return json(response, 200, { users: [{ localId: `uid-${email}`, email, emailVerified: true }] });
    }
    if (request.url!.startsWith('/v1/token')) {
      return json(response, 200, { access_token: idTokenFor(email), refresh_token: 'web-refresh', expires_in: '3600' });
    }
    json(response, 404, {});
  };

  const servers = [createServer(contentApi), createSecureServer(selfSigned(folder), firebase)] as const;
  await listen(servers[0], contentApiPort);
  await listen(servers[1], firebasePort);
  return { fromExtension, close: () => Promise.all(servers.map(close)) };
}
