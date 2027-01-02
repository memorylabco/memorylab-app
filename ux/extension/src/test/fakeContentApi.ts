import { vi } from 'vitest';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

// The content API's endpoints for the extension's session, answering only the requests the real ones accept.
export function fakeContentApi(baseUrl: string) {
  let issued = 0;
  const webTokens = new Map<string, string>();
  const refreshTokens = new Map<string, string>();
  const tokensFor = (email: string) => {
    const refreshToken = `refresh-${++issued}`;
    refreshTokens.set(refreshToken, email);
    return { token: `token-${issued}`, refreshToken, expiresIn: 3600 };
  };
  let held: Promise<void> | undefined;

  const api = {
    offline: false,
    requests: [] as string[],
    // The ID token the web app holds for an account.
    webTokenFor(email: string) {
      const token = `web-${++issued}`;
      webTokens.set(token, email);
      return token;
    },
    endSessions: () => refreshTokens.clear(),
    // Until the returned function is called, requests wait.
    hold() {
      let release = () => {};
      held = new Promise((resolve) => (release = resolve));
      return release;
    },
  };

  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    api.requests.push(url);
    await held;
    if (api.offline) throw new TypeError('Failed to fetch');
    const isJson = new Headers(init.headers).get('Content-Type') === 'application/json';
    const body = init.method === 'POST' && isJson ? JSON.parse(String(init.body)) : {};
    if (url === `${baseUrl}/authenticate/exchange-token`) {
      const email = webTokens.get(body.firebaseToken);
      return email ? json(200, { user: { id: 'u1', email }, ...tokensFor(email) }) : json(401, { error: 'Invalid Firebase token' });
    }
    if (url === `${baseUrl}/authenticate/refresh`) {
      const email = refreshTokens.get(body.refreshToken);
      return email ? json(200, tokensFor(email)) : json(401, { error: 'Invalid or expired refresh token' });
    }
    throw new Error(`The fake content API has no ${url}`);
  });

  return api;
}
