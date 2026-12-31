import { contentServer, type ContentServer } from '@memorylab/storage/test/contentServer';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export type Received = { path: string; token: string | null; body: any; at: number };

/**
 * The content API on a port of this test's own, as the storage harness's worker reaches it across origins: the user's
 * documents in memory, or, given `upstream`, the sync test host on the emulator. Either way the test can cut the
 * connection or let requests through one at a time.
 */
export async function startContentApi({ userId, upstream }: { userId: string; upstream?: string }) {
  const server: ContentServer = contentServer(userId);
  const received: Received[] = [];
  // The tokens Firebase would accept now; any other is expired.
  const accepted = new Set<string>();
  let inFlight = 0;
  let mostInFlight = 0;
  let stepping = false;
  let allowed = 0;
  const waiting: (() => void)[] = [];
  // Requests to a path the server takes and never answers, until the test ends.
  const unanswered = new Set<string>();
  const hung: (() => void)[] = [];

  const letThrough = () => {
    while (waiting.length && (!stepping || allowed > 0)) {
      if (stepping) allowed--;
      waiting.shift()!();
    }
  };

  const reply = (res: ServerResponse, status: number, body?: unknown) => {
    res.writeHead(status, { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' });
    res.end(body === undefined ? undefined : JSON.stringify(body));
  };

  async function handle(req: IncomingMessage, res: ServerResponse) {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'POST',
        'Access-Control-Allow-Headers': 'content-type, x-user-auth',
      });
      return res.end();
    }
    if (api.offline) return req.socket.destroy();
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const text = Buffer.concat(chunks).toString();
    const token = req.headers['x-user-auth'];
    const path = (req.url ?? '').replace(/^\/api/, '');
    received.push({ path, token: typeof token === 'string' ? token : null, body: text ? JSON.parse(text) : undefined, at: Date.now() });
    if (unanswered.has(path)) {
      await new Promise<void>((resolve) => hung.push(resolve));
      return req.socket.destroy();
    }
    await new Promise<void>((resolve) => {
      waiting.push(resolve);
      letThrough();
    });
    if (api.offline) return req.socket.destroy();
    if (api.fails) return reply(res, 500);
    if (typeof token !== 'string' || !accepted.has(token)) return reply(res, 401);

    inFlight++;
    mostInFlight = Math.max(mostInFlight, inFlight);
    try {
      if (upstream) {
        const response = await fetch(`${upstream}${path}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-USER-AUTH': `test-user:${userId}` },
          body: text,
        });
        return reply(res, response.status, await response.json().catch(() => undefined));
      }
      const body = text ? JSON.parse(text) : undefined;
      // Long enough for a second sync to overlap the first, were one to start.
      await new Promise((resolve) => setTimeout(resolve, 20));
      const answer =
        path === '/sync/pull'
          ? server.pull(body)
          : path === '/sync/push'
            ? server.push(body)
            : path === '/account/delete'
              ? deleteAccount()
              : { status: 404 };
      return reply(res, answer.status, answer.body);
    } finally {
      inFlight--;
    }
  }

  function deleteAccount() {
    if (api.deleteFails) return { status: 500 };
    server.deleteAll();
    return { status: 204 };
  }

  const http = createServer((req, res) => {
    handle(req, res).catch((error: unknown) => {
      // A page that reloads cuts off its sync request as it is read.
      if (!req.aborted && !req.destroyed) throw error;
    });
  });
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  const { port } = http.address() as AddressInfo;

  const api = {
    url: `http://127.0.0.1:${port}/api`,
    server,
    received,
    offline: false,
    /** Makes every request fail, as when the server is down. */
    fails: false,
    /** Makes `/account/delete` fail, as when the server can't delete the account. */
    deleteFails: false,
    accept(...tokens: string[]) {
      accepted.clear();
      for (const token of tokens) accepted.add(token);
    },
    pulls: () => received.filter((request) => request.path === '/sync/pull'),
    mostInFlight: () => mostInFlight,
    /** How many requests are being answered now, including any whose browser has given up on them. */
    inFlight: () => inFlight,
    /** Holds every request until `allow` lets it through. */
    step() {
      stepping = true;
    },
    allow(count = 1) {
      allowed += count;
      letThrough();
    },
    waiting: () => waiting.length,
    /** Takes every request to `path` from now on and never answers it. */
    neverAnswer(path: string) {
      unanswered.add(path);
    },
    /** Answers requests from now on. One it left unanswered stays so. */
    answerAgain() {
      unanswered.clear();
    },
    flow() {
      stepping = false;
      letThrough();
    },
    close: () =>
      new Promise<void>((resolve) => {
        stepping = false;
        letThrough();
        for (const resolve of hung) resolve();
        http.closeAllConnections();
        http.close(() => resolve());
      }),
  };
  return api;
}

export type ContentApi = Awaited<ReturnType<typeof startContentApi>>;
