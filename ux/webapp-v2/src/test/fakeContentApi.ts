import { vi } from 'vitest';
import { contentApiUrl } from '../auth/config';
import type { FakeFirebase } from './fakeFirebase';

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

// The content API's sign-in endpoints, answering only the requests the real ones accept.
export function fakeContentApi(firebase: FakeFirebase) {
  const api = {
    emailLinks: [] as { email: string; continueUrl: string }[],
    users: new Set<string>(),
    failEmailLinks: false,
    // Until the returned function is called, email-link requests wait.
    holdEmailLinks() {
      let release = () => {};
      held = new Promise<void>((resolve) => {
        release = resolve;
      });
      return () => {
        held = Promise.resolve();
        release();
      };
    },
  };
  let held = Promise.resolve();

  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    const isJson = new Headers(init.headers).get('Content-Type') === 'application/json';

    if (init.method === 'POST' && isJson && url === `${contentApiUrl}/authenticate/email-link`) {
      await held;
      if (!body?.email) return json(400, { error: 'Missing email' });
      if (api.failEmailLinks) return json(400, { error: 'Failed to send sign-in link' });
      api.emailLinks.push({ email: body.email, continueUrl: body.continueUrl });
      return json(200);
    }

    if (init.method === 'POST' && isJson && url === `${contentApiUrl}/authenticate`) {
      const account = body?.firebaseToken && firebase.verifyIdToken(body.firebaseToken);
      if (!account) return json(401, { error: 'Invalid Firebase token' });
      api.users.add(account.email);
      return json(200, {
        user: { id: account.id, email: account.email, name: '', picture: '', aiCredit: 10 },
        token: body.firebaseToken,
      });
    }

    throw new Error(`The fake content API has no ${init.method ?? 'GET'} ${url}`);
  });

  return api;
}
