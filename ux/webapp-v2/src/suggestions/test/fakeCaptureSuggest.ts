import { vi } from 'vitest';

import { contentApiUrl } from '../../auth/config';
import type { FakeFirebase } from '../../test/fakeFirebase';

type Capture = {
  kind: 'flashcard' | 'cloze' | null;
  title: string;
  content: string;
  decks: { id: string; title: string }[];
  tags: string[];
};

export type SentCapture = Capture & { userId: string };

const json = (status: number, body: unknown) => Response.json(body, { status });

const isString = (value: unknown): value is string => typeof value === 'string';

const isCapture = (capture: any): capture is Capture =>
  [null, 'flashcard', 'cloze'].includes(capture?.kind) &&
  isString(capture.title) &&
  isString(capture.content) &&
  Array.isArray(capture.decks) &&
  capture.decks.every((deck: any) => isString(deck?.id) && isString(deck?.title)) &&
  Array.isArray(capture.tags) &&
  capture.tags.every(isString);

/**
 * The content API's `/ai/completion` with the capture-suggest preset, answering only a request the real one accepts.
 * `pick` plays the model, naming a deck id for the note. As the API does, the reply keeps that id only if the request
 * listed the deck. `fail` answers with that status instead.
 */
export function fakeCaptureSuggest(firebase: FakeFirebase, pick: (note: { title: string; content: string }) => string | null) {
  const holds = new Set<{ match: (capture: Capture) => boolean; until: Promise<void> }>();
  const fake = {
    sent: [] as SentCapture[],
    mostAtOnce: 0,
    fail: undefined as number | undefined,
    /** Keeps the replies to requests `match` picks, or to every request, until released. */
    hold(match: (capture: Capture) => boolean = () => true) {
      let release!: () => void;
      const held = { match, until: new Promise<void>((resolve) => (release = resolve)) };
      holds.add(held);
      return () => {
        holds.delete(held);
        release();
      };
    },
  };
  let inFlight = 0;

  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    // fetch sends nothing on a signal already aborted.
    init.signal?.throwIfAborted();
    if (init.method !== 'POST' || url !== `${contentApiUrl}/ai/completion`) {
      throw new Error(`The fake content API has no ${init.method ?? 'GET'} ${url}`);
    }
    const headers = new Headers(init.headers);
    const account = firebase.verifyIdToken(headers.get('X-USER-AUTH') ?? '');
    if (!account) return json(401, { error: 'Unauthorized' });
    const body = JSON.parse(String(init.body ?? 'null'));
    if (headers.get('Content-Type') !== 'application/json' || body?.preset !== 'capture-suggest' || !isCapture(body.capture)) {
      return json(400, { error: 'Capture is required' });
    }
    fake.sent.push({ ...body.capture, userId: account.id });

    inFlight += 1;
    fake.mostAtOnce = Math.max(fake.mostAtOnce, inFlight);
    try {
      const signal = init.signal;
      await Promise.race([
        Promise.all([...holds].filter((held) => held.match(body.capture)).map((held) => held.until)),
        new Promise((_, reject) =>
          signal?.addEventListener('abort', () => reject(new DOMException('The request was aborted', 'AbortError'))),
        ),
      ]);
    } finally {
      inFlight -= 1;
    }

    if (fake.fail) return json(fake.fail, { error: 'The AI reply could not be used.' });
    const capture = body.capture as Capture;
    const deckId = pick({ title: capture.title, content: capture.content });
    const listed = capture.decks.some((deck) => deck.id === deckId);
    return json(200, { text: JSON.stringify({ flashcard: null, cloze: null, deckId: listed ? deckId : null, tags: [] }) });
  });

  return fake;
}
