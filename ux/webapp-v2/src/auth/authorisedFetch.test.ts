// @vitest-environment node
import { aiClient } from '@memorylab/agent/ai';
import { completionReply, fakeAiEndpoint } from '@memorylab/agent/test/fakeAiEndpoint';
import { afterEach, expect, it, vi } from 'vitest';

import { authorisedFetch } from './authorisedFetch';

const API = 'https://api.test/api';

afterEach(() => vi.unstubAllGlobals());

it('has the browser keep no copy of an answer, which can hold the text of notes', async () => {
  const ai = fakeAiEndpoint(API, 'test-token');
  const caches: (RequestCache | undefined)[] = [];
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    caches.push(init.cache);
    return ai.fetch(url, init);
  });
  ai.reply('/ai/completion', completionReply('Hello.'));

  await aiClient(authorisedFetch(API, async () => 'test-token')).complete({ messages: [{ role: 'user', content: 'Hi' }] });

  expect(caches).toEqual(['no-store']);
});

it('asks for a fresh token and sends again when the content API refuses the first', async () => {
  const ai = fakeAiEndpoint(API, 'test-token');
  vi.stubGlobal('fetch', ai.fetch);
  ai.reply('/ai/completion', completionReply('Hello.'));
  let fresh = false;
  const client = aiClient(authorisedFetch(API, async (force) => (force ? ((fresh = true), 'test-token') : 'expired')));

  expect(await client.complete({ messages: [{ role: 'user', content: 'Hi' }] })).toBe('Hello.');
  expect(fresh).toBe(true);
});
