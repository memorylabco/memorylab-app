import { vi } from 'vitest';

import { contentApiUrl } from '../../auth/config';
import type { FakeFirebase } from '../../test/fakeFirebase';

type Kind = 'flashcard' | 'cloze' | null;

type Capture = {
  kind: Kind;
  title: string;
  content: string;
  decks: { id: string; title: string }[];
  tags: string[];
};

export type SentCapture = Capture & { userId: string };

export type SentRelate = { preset: 'relate-recall' | 'relate-rerank'; prompt: string; userId: string };

type Note = { title: string; content: string };

/** What the model answers, given the note it was sent. */
export type Model = {
  deck?: (note: Note) => string | null;
  tags?: (note: Note) => string[];
  flashcard?: (note: Note) => { front: string; back: string; hint: string } | null;
  cloze?: (note: Note) => { title: string; text: string; answers: string[] } | null;
  /** The titles, among the candidates listed, that the model relates to the anchor note the prompt holds. */
  related?: (candidates: string[], prompt: string) => string[];
};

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

const relatePresets = ['relate-recall', 'relate-rerank'];

const isRelate = (body: any) =>
  relatePresets.includes(body?.preset) &&
  Array.isArray(body.messages) &&
  body.messages.length === 1 &&
  body.messages[0]?.role === 'user' &&
  isString(body.messages[0]?.content);

// The candidates of a relate prompt, by their number: `0: Title` for recall, `0: ### Title` for rerank.
function candidatesOf(prompt: string): string[] {
  const list = prompt.slice(prompt.indexOf('Candidate notes'));
  return [...list.matchAll(/^(\d+): (?:### )?(.*)$/gm)].map((match) => match[2]!);
}

/**
 * The content API's `/ai/completion`, answering only a request the real one accepts: the capture-suggest preset, and
 * the relate presets. `model` plays the model. As the API does, a capture reply keeps a deck id only if the request
 * listed the deck, tags only if it sent them, and a card only of the kind asked for. `fail` answers with that status.
 */
export function fakeAi(firebase: FakeFirebase, model: Model) {
  type Held = { match: (capture: Capture | null) => boolean; until: Promise<void> };
  const holds = new Set<Held>();
  const fake = {
    sent: [] as SentCapture[],
    relate: [] as SentRelate[],
    mostAtOnce: 0,
    fail: undefined as number | undefined,
    /** Keeps the replies to capture requests `match` picks, or to every request, until released. */
    hold(match: (capture: Capture) => boolean = () => true) {
      return fake.holdAny((capture) => capture !== null && match(capture));
    },
    /** Keeps the replies to the relate presets until released. */
    holdRelate() {
      return fake.holdAny((capture) => capture === null);
    },
    holdAny(match: (capture: Capture | null) => boolean = () => true) {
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
    const capture = body?.preset === 'capture-suggest' && isCapture(body.capture) ? (body.capture as Capture) : null;
    if (headers.get('Content-Type') !== 'application/json' || (!capture && !isRelate(body))) {
      return json(400, { error: 'Capture is required' });
    }
    const prompt: string = capture ? '' : body.messages[0].content;
    if (capture) fake.sent.push({ ...capture, userId: account.id });
    else fake.relate.push({ preset: body.preset, prompt, userId: account.id });

    inFlight += 1;
    fake.mostAtOnce = Math.max(fake.mostAtOnce, inFlight);
    try {
      const signal = init.signal;
      await Promise.race([
        Promise.all([...holds].filter((held) => held.match(capture)).map((held) => held.until)),
        new Promise((_, reject) =>
          signal?.addEventListener('abort', () => reject(new DOMException('The request was aborted', 'AbortError'))),
        ),
      ]);
    } finally {
      inFlight -= 1;
    }

    if (fake.fail) return json(fake.fail, { error: 'The AI reply could not be used.' });
    if (!capture) {
      const candidates = candidatesOf(prompt);
      const related = new Set(model.related?.(candidates, prompt) ?? []);
      const picked = candidates.flatMap((title, index) => (related.has(title) ? [index] : []));
      const text =
        body.preset === 'relate-recall'
          ? { indices: picked }
          : {
              matches: picked.map((index, at) => ({
                index,
                relationType: 'same_domain',
                confidence: 0.9 - at / 100,
                explanation: 'Both are about the same topic.',
              })),
            };
      return json(200, { text: JSON.stringify(text) });
    }
    const note = { title: capture.title, content: capture.content };
    const deckId = model.deck?.(note) ?? null;
    const reply = {
      flashcard: capture.kind === 'flashcard' ? (model.flashcard?.(note) ?? null) : null,
      cloze: capture.kind === 'cloze' ? (model.cloze?.(note) ?? null) : null,
      deckId: capture.decks.some((deck) => deck.id === deckId) ? deckId : null,
      tags: (model.tags?.(note) ?? []).filter((tag) => capture.tags.includes(tag)),
    };
    return json(200, { text: JSON.stringify(reply) });
  });

  return fake;
}

/** The capture-suggest preset alone, with `pick` naming a deck id for the note. */
export const fakeCaptureSuggest = (firebase: FakeFirebase, pick: (note: Note) => string | null) =>
  fakeAi(firebase, { deck: pick });
