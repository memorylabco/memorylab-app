import type { Database } from '@memorylab/storage';
import { createDocument, getDocument } from '@memorylab/storage';
import { contentServer } from '@memorylab/storage/test/contentServer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { frameContent } from '../frame/frameContent';
import { createAccountTables, removeAccount, signInAccount } from '../storage/accounts';
import { nodeStorage } from '../test/nodeStorage';
import { createSyncTables } from './syncStatus';
import { workerSync } from './workerSync';

const minute = 60_000;

let db: Database;
let server: ReturnType<typeof contentServer>;
let status: 'up' | 'failing' | 'hung' | 'silent' | 'slow';
let signIn: 'ready' | 'silent';
let requests: number;
let told: number;
let sync: ReturnType<typeof workerSync>;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-31T09:00:00.000Z') });
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  db = nodeStorage().db;
  createSyncTables(db);
  createAccountTables(db);
  server = contentServer('ada');
  status = 'up';
  signIn = 'ready';
  requests = 0;
  told = 0;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    requests++;
    const answer = status;
    if (answer === 'hung') {
      await new Promise((resolve) => setTimeout(resolve, 2 * minute));
      throw new TypeError('Failed to fetch');
    }
    if (answer === 'silent') await unanswered(init.signal);
    if (answer === 'failing') return new Response(null, { status: 500 });
    const body = JSON.parse(String(init.body));
    const reply = url.endsWith('/sync/pull') ? server.pull(body) : server.push(body);
    const text = JSON.stringify(reply.body);
    if (answer === 'slow') return new Response(inPieces(text, init.signal), { status: reply.status });
    return new Response(text, { status: reply.status });
  });
  const held = { lost: false };
  sync = workerSync(
    {
      hold: () => held,
      open: async () => db,
      token: async () => (signIn === 'silent' ? new Promise<string>(() => {}) : 'token'),
      stays: async () => {},
      stored: () => told++,
      busy: () => {},
      whenAwake: (task) => task(),
    },
    { contentApiUrl: 'https://api.test/api' },
  );
});

afterEach(() => {
  sync.released();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A request on a connection that went dead without a word: it ends only once the browser gives up on it. */
const unanswered = (signal: AbortSignal | null | undefined) =>
  new Promise<never>((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason)));

/** An answer that arrives over three minutes, a piece each half a minute. */
function inPieces(text: string, signal: AbortSignal | null | undefined) {
  const size = Math.ceil(text.length / 6);
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      signal?.addEventListener('abort', () => controller.error(signal.reason));
      for (let at = 0; at < text.length && !signal?.aborted; at += size) {
        await new Promise((resolve) => setTimeout(resolve, 30_000));
        if (!signal?.aborted) controller.enqueue(new TextEncoder().encode(text.slice(at, at + size)));
      }
      if (!signal?.aborted) controller.close();
    },
  });
}

const write = (id: string, content = '') => createDocument(db, { id, userId: 'ada', contentType: 'note', title: id, content });

const failing = () => frameContent(db, 'ada').sync.failing === true;
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** As the page reports the browser going offline or coming back. */
function connection(online: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
  void sync.connectionChanged();
}

async function open() {
  sync.setUser('ada');
  sync.holding();
  await pass(0);
}

describe('a sync that fails', () => {
  it('counts as failing once it has failed for a minute, tells the tabs, and stops once one works', async () => {
    await open();
    status = 'failing';
    await pass(minute);
    expect(failing()).toBe(false);

    const before = told;
    await pass(minute - 1000);
    expect(failing()).toBe(false);
    await pass(2000);
    expect(failing()).toBe(true);
    expect(told).toBeGreaterThan(before);

    status = 'up';
    const whileFailing = told;
    await pass(minute);
    expect(failing()).toBe(false);
    expect(told).toBeGreaterThan(whileFailing);
  });

  it('counts from its first failure, whatever starts it, not from the timer', async () => {
    await open();
    await pass(20_000);
    status = 'failing';
    createDocument(db, { id: 'n1', userId: 'ada', contentType: 'note', title: 'Edited' });
    sync.sync();
    await pass(minute - 1000);
    expect(failing()).toBe(false);

    await pass(2000);

    expect(failing()).toBe(true);
  });

  it('does not count as failing when one in the same minute works', async () => {
    await open();
    status = 'failing';
    sync.sync();
    await pass(30_000);
    status = 'up';
    sync.sync();
    await pass(1000);
    status = 'failing';
    sync.sync();

    await pass(50_000);

    expect(failing()).toBe(false);
  });

  it('does not count as failing while the browser is offline, nor until a minute after it is back', async () => {
    await open();
    status = 'failing';
    await pass(2 * minute + 1000);
    expect(failing()).toBe(true);

    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await pass(minute);
    expect(failing()).toBe(false);
    await pass(5 * minute);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    sync.sync();
    await pass(50_000);

    expect(failing()).toBe(false);
  });

  it('starts a new minute after a short time offline between two tries', async () => {
    await open();
    status = 'failing';
    sync.sync();
    await pass(5000);

    connection(false);
    await pass(50_000);
    connection(true);
    sync.sync();
    await pass(50_000);
    expect(failing()).toBe(false);
    await pass(11_000);

    expect(failing()).toBe(true);
  });

  it('stops counting as failing as soon as the browser goes offline', async () => {
    await open();
    status = 'failing';
    await pass(2 * minute + 1000);
    expect(failing()).toBe(true);
    const before = told;

    connection(false);
    await pass(1000);

    expect(failing()).toBe(false);
    expect(told).toBeGreaterThan(before);
  });

  it('does not count the wait of a request sent before the browser went offline', async () => {
    await open();
    status = 'hung';
    sync.sync();
    await pass(minute);
    connection(false);
    await pass(30_000);
    connection(true);

    await pass(31_000);

    expect(failing()).toBe(false);
  });

  it('counts the time a request waited for a server that never answered', async () => {
    await open();
    status = 'hung';
    sync.sync();

    await pass(2 * minute + 1000);

    expect(failing()).toBe(true);
  });

  it('does not count the time no tab was open to sync', async () => {
    await open();
    status = 'failing';
    await pass(3 * minute);
    expect(failing()).toBe(true);
    sync.released();
    await pass(24 * 60 * minute);

    sync.holding();
    await pass(50_000);
    expect(failing()).toBe(false);
    await pass(11_000);

    expect(failing()).toBe(true);
  });

  it('does not count a sleep that cut a request short', async () => {
    await open();
    status = 'hung';
    sync.sync();
    await pass(1000);
    vi.setSystemTime(Date.now() + 60 * minute);

    await pass(2 * minute);

    expect(failing()).toBe(false);
  });

  it('tells the tabs of each change, over a sleep between tries or during one', async () => {
    await open();
    let shown = failing();
    const tabs = () => {
      if (told === heard) return;
      heard = told;
      shown = failing();
    };
    let heard = told;
    const agrees = async (ms: number) => {
      await pass(ms);
      tabs();
      expect(shown).toBe(failing());
    };
    status = 'failing';
    await agrees(3 * minute);
    expect(shown).toBe(true);

    vi.setSystemTime(Date.now() + 60 * minute);
    await agrees(minute);
    expect(shown).toBe(false);
    await agrees(2 * minute);
    expect(shown).toBe(true);

    status = 'hung';
    sync.sync();
    await agrees(1000);
    vi.setSystemTime(Date.now() + 60 * minute);
    // Any write has a tab read again.
    shown = failing();
    status = 'failing';
    await agrees(2 * minute);
    await agrees(2 * minute);

    expect(shown).toBe(true);
  });

  it('goes on being tried each minute', async () => {
    await open();
    status = 'failing';
    await pass(3 * minute);
    const before = requests;

    await pass(5 * minute);

    expect(requests - before).toBeGreaterThanOrEqual(5);
    expect(requests - before).toBeLessThanOrEqual(6);
  });
});

describe('a sync asked for as another ends', () => {
  const microtasks = async (count: number) => {
    for (let i = 0; i < count; i++) await Promise.resolve();
  };

  // One of these falls between the last sync looking for another request and its being over.
  it.each(Array.from({ length: 12 }, (_, i) => i))('is run, asked for %i steps into the other', async (steps) => {
    removeAccount(db, 'ada');
    createDocument(db, { id: 'n1', userId: 'ada', contentType: 'note', title: 'Written as it ended' });
    const end = vi.waitFor(() => expect(server.get('n1')).toBeDefined(), { timeout: 1000, interval: 10 });
    sync.setUser('ada');

    await microtasks(steps);
    signInAccount(db, 'ada', Date.now(), []);
    sync.sync();

    await end;
  });
});

describe('a request that is never answered', () => {
  it('is given up on after a minute, which counts as failing, and the edit is sent once the server answers', async () => {
    await open();
    status = 'silent';
    write('n1');
    sync.sync();
    await pass(minute + 1000);
    expect(failing()).toBe(true);

    status = 'up';
    await pass(minute);

    expect(server.get('n1')).toBeDefined();
    expect(failing()).toBe(false);
  });

  it('is given up on when its answer stops half-way', async () => {
    await open();
    server.save({ id: 'n1', title: 'From the phone' });
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
      const half = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"documents":['));
          init.signal?.addEventListener('abort', () => controller.error(init.signal?.reason));
        },
      });
      return new Response(half);
    });
    sync.sync();
    await pass(1000);
    vi.stubGlobal('fetch', real);

    await pass(minute);

    expect(getDocument(db, 'ada', 'n1')?.title).toBe('From the phone');
  });

  it('is given up on as soon as the browser comes back online', async () => {
    await open();
    status = 'silent';
    write('n1');
    sync.sync();
    await pass(1000);
    connection(false);
    await pass(4000);

    status = 'up';
    connection(true);
    sync.sync();
    await pass(1000);

    expect(server.get('n1')).toBeDefined();
  });

  it('is given up on by the first edit after the computer wakes', async () => {
    await open();
    status = 'silent';
    write('n1');
    sync.sync();
    await pass(1000);
    // The clock moves on in a sleep, and timers don't.
    vi.setSystemTime(Date.now() + 60 * minute);

    status = 'up';
    write('n2');
    sync.sync();
    await pass(1000);

    expect(server.get('n1')).toBeDefined();
    expect(server.get('n2')).toBeDefined();
  });

  it('is given up on while it waits for an ID token that never comes', async () => {
    await open();
    signIn = 'silent';
    write('n1');
    sync.sync();
    await pass(minute + 1000);
    expect(failing()).toBe(true);

    signIn = 'ready';
    await pass(minute);

    expect(server.get('n1')).toBeDefined();
  });

  it('leaves the next holder to send the edit, when it waited for an ID token as another tab took over', async () => {
    await open();
    signIn = 'silent';
    write('n1');
    sync.sync();
    await pass(1000);
    sync.released();

    signIn = 'ready';
    sync.holding();
    await pass(1000);

    expect(server.get('n1')).toBeDefined();
  });
});

describe('a request that is slow', () => {
  it('is not given up on while its answer keeps arriving', async () => {
    await open();
    server.save({ id: 'n1', title: 'From the phone', content: 'x'.repeat(6000) });
    status = 'slow';
    sync.sync();

    await pass(3 * minute + 1000);

    expect(getDocument(db, 'ada', 'n1')?.title).toBe('From the phone');
  });

  // Each sends at 11 kB a second. A character of Chinese is three bytes.
  it.each([
    ['English', 'x'.repeat(1_000_000), 91_000],
    ['Chinese', '忆'.repeat(500_000), 137_000],
  ])('gets longer to send more, in %s', async (_, text, takes) => {
    await open();
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (String(init.body).length >= text.length) {
        await Promise.race([new Promise((resolve) => setTimeout(resolve, takes)), unanswered(init.signal)]);
      }
      return real(url, init);
    });
    write('n1', text);
    sync.sync();

    await pass(takes + 1000);

    expect(server.get('n1')).toBeDefined();
  });
});

describe('a push so large that it may take over ten minutes', () => {
  // Six megabytes, given eleven minutes.
  const large = 'x'.repeat(6_000_000);

  it('counts as failing once it is given up on, and still does after the next', async () => {
    await open();
    status = 'silent';
    write('n1', large);
    sync.sync();

    await pass(11.5 * minute);
    expect(failing()).toBe(true);
    await pass(11.5 * minute);

    expect(failing()).toBe(true);
  });

  it('does not count a sleep that cut it short', async () => {
    await open();
    status = 'silent';
    write('n1', large);
    sync.sync();
    await pass(1000);
    vi.setSystemTime(Date.now() + 60 * minute);
    status = 'up';

    sync.sync();
    await pass(1000);

    expect(failing()).toBe(false);
    expect(server.get('n1')).toBeDefined();
  });

  it('is given up on after a minute while it waits for an ID token', async () => {
    await open();
    signIn = 'silent';
    write('n1', large);
    sync.sync();

    await pass(minute + 1000);

    expect(failing()).toBe(true);
  });
});

describe('a sign-in that has expired', () => {
  it('counts as failing, and the edit is sent once the token is good again', async () => {
    await open();
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', async () => new Response(null, { status: 401 }));
    write('n1');
    sync.sync();
    await pass(minute + 1000);
    expect(failing()).toBe(true);

    vi.stubGlobal('fetch', real);
    await pass(minute);

    expect(server.get('n1')).toBeDefined();
    expect(failing()).toBe(false);
  });
});
