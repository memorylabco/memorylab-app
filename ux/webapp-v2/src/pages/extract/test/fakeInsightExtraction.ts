import { vi } from 'vitest';

import { contentApiUrl } from '../../../auth/config';
import type { FakeFirebase } from '../../../test/fakeFirebase';

export type Insight = { title: string; content: string };

export type SentExtraction = { text: string; userId: string; aborted: () => boolean };

const json = (status: number, body: unknown) => Response.json(body, { status });

const isMessage = (message: any) =>
  ['user', 'assistant', 'system'].includes(message?.role) &&
  (message.content === undefined || typeof message.content === 'string');

/**
 * The content API's `/ai/completion` with the insight-extraction preset, answering only a request the real one
 * accepts. `extract` plays the model, given the text of the last message. `fail` answers with that status instead. A
 * capture-suggest request goes to the fake stubbed before this one.
 */
export function fakeInsightExtraction(firebase: FakeFirebase, extract: (text: string) => Insight[]) {
  const holds = new Set<Promise<void>>();
  const fake = {
    sent: [] as SentExtraction[],
    fail: undefined as number | undefined,
    /** Keeps every reply until released. */
    hold() {
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      holds.add(held);
      return () => {
        holds.delete(held);
        release();
      };
    },
  };

  const before = globalThis.fetch;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    if (JSON.parse(String(init.body ?? 'null'))?.preset === 'capture-suggest') return before(input, init);
    // fetch sends nothing on a signal already aborted.
    init.signal?.throwIfAborted();
    if (init.method !== 'POST' || url !== `${contentApiUrl}/ai/completion`) {
      throw new Error(`The fake content API has no ${init.method ?? 'GET'} ${url}`);
    }
    const headers = new Headers(init.headers);
    const account = firebase.verifyIdToken(headers.get('X-USER-AUTH') ?? '');
    if (!account) return json(401, { error: 'Unauthorized' });
    const body = JSON.parse(String(init.body ?? 'null'));
    const messages = body?.messages;
    if (
      headers.get('Content-Type') !== 'application/json' ||
      !Array.isArray(messages) ||
      messages.length === 0 ||
      !messages.every(isMessage)
    ) {
      return json(400, { error: 'Messages is required' });
    }
    if (body.preset !== 'insight-extraction')
      throw new Error(`The fake answers only insight-extraction, not ${body.preset}`);
    const signal = init.signal;
    const text = String(messages.at(-1).content ?? '');
    fake.sent.push({ text, userId: account.id, aborted: () => signal?.aborted === true });

    await Promise.race([
      Promise.all([...holds]),
      new Promise((_, reject) =>
        signal?.addEventListener('abort', () => reject(new DOMException('The request was aborted', 'AbortError'))),
      ),
    ]);

    if (fake.fail) return json(fake.fail, { error: 'Request could not be processed.' });
    return json(200, { text: JSON.stringify({ insights: extract(text) }) });
  });

  return fake;
}
