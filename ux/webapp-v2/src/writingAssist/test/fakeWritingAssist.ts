import { vi } from 'vitest';

import { contentApiUrl } from '../../auth/config';
import type { FakeFirebase } from '../../test/fakeFirebase';

/** What the writing-assistant preset reads from its one user message, and for part of a sentence, its text with [gap] in its place. */
export type WritingRequest = { context: string; selected: string; request: string; sentence?: string };

const json = (status: number, body: unknown) => Response.json(body, { status });

const isWriting = (body: any) =>
  body?.preset === 'writing-assistant' &&
  Array.isArray(body.messages) &&
  body.messages.length === 1 &&
  body.messages[0]?.role === 'user' &&
  typeof body.messages[0]?.content === 'string';

// The preset tells its modes apart by "Selected text:", and v1 writes the parts in this order.
function partsOf(content: string): WritingRequest | null {
  const match = /^Context:\n([\s\S]*)\n\nSelected text:\n([\s\S]*)\n\nRequest: ([\s\S]*?)(\n\nThe selected text is part of a sentence[\s\S]*)?$/.exec(content);
  if (!match) return null;
  const sentence = match[4]?.split('\n').find((line) => line.includes('[gap]') && !line.endsWith(':'));
  return { context: match[1]!, selected: match[2]!, request: match[3]!, ...(sentence && { sentence }) };
}

/**
 * The content API's `/ai/completion` with the `writing-assistant` preset, answering only a request the real one
 * accepts. `answer` plays the model. `hold()` keeps the next reply until its release, as a model still writing.
 */
export function fakeWritingAssist(firebase: FakeFirebase, answer: (request: WritingRequest) => string) {
  const fake = {
    sent: [] as WritingRequest[],
    signals: [] as (AbortSignal | undefined)[],
    holding: null as Promise<void> | null,
    fail: undefined as number | undefined,
    hold() {
      let release!: () => void;
      fake.holding = new Promise<void>((resolve) => (release = resolve));
      return () => release();
    },
  };

  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    init.signal?.throwIfAborted();
    if (init.method !== 'POST' || url !== `${contentApiUrl}/ai/completion`) {
      throw new Error(`The fake content API has no ${init.method ?? 'GET'} ${url}`);
    }
    const headers = new Headers(init.headers);
    if (!firebase.verifyIdToken(headers.get('X-USER-AUTH') ?? '')) return json(401, { error: 'Unauthorized' });
    const body = JSON.parse(String(init.body ?? 'null'));
    const parts = isWriting(body) ? partsOf(body.messages[0].content) : null;
    if (headers.get('Content-Type') !== 'application/json' || !parts) return json(400, { error: 'Bad request' });
    fake.sent.push(parts);
    fake.signals.push(init.signal ?? undefined);

    const held = fake.holding;
    fake.holding = null;
    if (held) {
      await new Promise<void>((resolve, reject) => {
        held.then(resolve);
        init.signal?.addEventListener('abort', () => reject(init.signal!.reason));
      });
    }
    if (fake.fail) return json(fake.fail, { error: 'The AI reply could not be used.' });
    return json(200, { text: answer(parts) });
  });

  return fake;
}
