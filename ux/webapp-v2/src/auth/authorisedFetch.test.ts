// @vitest-environment node
import { aiClient } from '@memorylab/agent/ai';
import { completionReply, fakeAiEndpoint } from '@memorylab/agent/test/fakeAiEndpoint';
import { afterEach, expect, it, vi } from 'vitest';

import { authorisedFetch } from './authorisedFetch';

const API = 'https://api.test/api';

afterEach(() => vi.unstubAllGlobals());

it('asks for a fresh token and sends again when the content API refuses the first', async () => {
  const ai = fakeAiEndpoint(API, 'test-token');
  vi.stubGlobal('fetch', ai.fetch);
  ai.reply('/ai/completion', completionReply('Hello.'));
  let fresh = false;
  const client = aiClient(authorisedFetch(API, async (force) => (force ? ((fresh = true), 'test-token') : 'expired')));

  expect(await client.complete({ messages: [{ role: 'user', content: 'Hi' }] })).toBe('Hello.');
  expect(fresh).toBe(true);
});
