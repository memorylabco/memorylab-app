import type { RelatedNotesQuery } from '@memorylab/storage';
import { vi } from 'vitest';

import { contentApiUrl } from '../../auth/config';
import type { FakeFirebase } from '../../test/fakeFirebase';
import { relatedNotesReply, type Nearest } from '../../test/relatedNotesReply';

type Kind = 'flashcard' | 'cloze' | 'pick' | null;

type Capture = {
  /** The card asked for, where `pick` leaves its kind, or having none, to the model, and null or missing asks for none. */
  kind?: Kind;
  title: string;
  content: string;
  decks: { id: string; title: string }[];
  tags: string[];
  /** The note asked about, which the API leaves out of its nearest notes. */
  noteId?: string;
  /** Whether to suggest new tags when none sent fits. */
  suggestNewTags?: boolean;
};

export type SentCapture = Capture & { userId: string };

export type SentRelated = RelatedNotesQuery & { userId: string };

type Note = { title: string; content: string };

/** What the model answers, given the note it was sent. */
export type Model = {
  deck?: (note: Note) => string | null;
  tags?: (note: Note) => string[];
  newTags?: (note: Note) => string[];
  flashcard?: (note: Note) => { front: string; back: string; hint: string } | null;
  cloze?: (note: Note) => { title: string; text: string; answers: string[] } | null;
  /** The kind of card it picks, or none. */
  pick?: (note: Note) => 'flashcard' | 'cloze' | null;
  /** The vector search behind `/notes/related`. */
  related?: Nearest;
};

const json = (status: number, body: unknown) => Response.json(body, { status });

const isString = (value: unknown): value is string => typeof value === 'string';

const isCapture = (capture: any): capture is Capture =>
  typeof capture === 'object' &&
  capture !== null &&
  [undefined, null, 'flashcard', 'cloze', 'pick'].includes(capture.kind) &&
  isString(capture.title) &&
  isString(capture.content) &&
  Array.isArray(capture.decks) &&
  capture.decks.every((deck: any) => isString(deck?.id) && isString(deck?.title)) &&
  Array.isArray(capture.tags) &&
  capture.tags.every(isString) &&
  (capture.noteId === undefined || isString(capture.noteId)) &&
  [undefined, true, false].includes(capture.suggestNewTags);

/**
 * The content API's `/ai/completion` with the capture-suggest preset, and its `/notes/related`, answering only a
 * request the real ones accept. `model` plays the model and the vector search. As the API does, a capture reply keeps a
 * deck id only if the request listed the deck, tags only if it sent them, and a card only of the kind asked for. It has at most two new tags, only if asked for and no tag
 * sent fits. `sent` has the requests for a deck and tags, and `drafts` those for a card. `fail` answers capture requests with that
 * status, `failDrafts` only those for a card, and `failRelated` those to `/notes/related`.
 */
export function fakeAi(firebase: FakeFirebase, model: Model) {
  type Held = { match: (capture: Capture | null) => boolean; until: Promise<void> };
  const holds = new Set<Held>();
  const fake = {
    sent: [] as SentCapture[],
    drafts: [] as SentCapture[],
    related: [] as SentRelated[],
    mostAtOnce: 0,
    /** Whether the API is one from before new tags, which ignores a request for them. */
    beforeNewTags: false,
    /** Whether the API is one from before it could pick a card's kind, which refuses a request to. */
    beforePick: false,
    fail: undefined as number | undefined,
    failDrafts: undefined as number | undefined,
    failRelated: undefined as number | undefined,
    /** Keeps the replies to capture requests `match` picks, or to every request, until released. */
    hold(match: (capture: Capture) => boolean = () => true) {
      return fake.holdAny((capture) => capture !== null && match(capture));
    },
    /** Keeps the replies to `/notes/related` until released. */
    holdRelated() {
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
    const related = url === `${contentApiUrl}/notes/related`;
    if (init.method !== 'POST' || (url !== `${contentApiUrl}/ai/completion` && !related)) {
      throw new Error(`The fake content API has no ${init.method ?? 'GET'} ${url}`);
    }
    const headers = new Headers(init.headers);
    const account = firebase.verifyIdToken(headers.get('X-USER-AUTH') ?? '');
    if (!account) return json(401, { error: 'Unauthorized' });
    const body = JSON.parse(String(init.body ?? 'null'));
    const capture = !related && body?.preset === 'capture-suggest' && isCapture(body.capture) ? (body.capture as Capture) : null;
    if (headers.get('Content-Type') !== 'application/json' || (!capture && !related)) {
      return json(400, { error: 'Capture is required' });
    }
    if (capture) (capture.kind ? fake.drafts : fake.sent).push({ ...capture, userId: account.id });
    else fake.related.push({ ...body, userId: account.id });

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

    if (!capture) return relatedNotesReply(body, model.related ?? (() => []), fake.failRelated);
    if (fake.beforePick && capture.kind === 'pick') return json(400, { error: 'Kind must be flashcard, cloze or null' });
    const fail = fake.fail ?? (capture.kind ? fake.failDrafts : undefined);
    if (fail) return json(fail, { error: 'The AI reply could not be used.' });
    const note = { title: capture.title, content: capture.content };
    const deckId = model.deck?.(note) ?? null;
    const tags = (model.tags?.(note) ?? []).filter((tag) => capture.tags.includes(tag));
    const kind = capture.kind === 'pick' ? model.pick?.(note) : capture.kind;
    const reply = {
      flashcard: kind === 'flashcard' ? (model.flashcard?.(note) ?? null) : null,
      cloze: kind === 'cloze' ? (model.cloze?.(note) ?? null) : null,
      deckId: capture.decks.some((deck) => deck.id === deckId) ? deckId : null,
      tags,
      ...(capture.suggestNewTags && !fake.beforeNewTags
        ? { newTags: tags.length > 0 ? [] : (model.newTags?.(note) ?? []).slice(0, 2) }
        : {}),
    };
    return json(200, { text: JSON.stringify(reply) });
  });

  return fake;
}

/** The capture-suggest preset alone, with `pick` naming a deck id for the note. */
export const fakeCaptureSuggest = (firebase: FakeFirebase, pick: (note: Note) => string | null) =>
  fakeAi(firebase, { deck: pick });
