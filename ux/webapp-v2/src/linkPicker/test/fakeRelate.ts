import { vi } from 'vitest';

import { contentApiUrl } from '../../auth/config';
import type { FakeFirebase } from '../../test/fakeFirebase';

export type RelateRequest = { preset: 'relate-recall' | 'relate-rerank'; messages: { role: string; content: string }[] };

const json = (status: number, body: unknown) => Response.json(body, { status });

const isRelate = (body: any): body is RelateRequest =>
  ['relate-recall', 'relate-rerank'].includes(body?.preset) &&
  Array.isArray(body.messages) &&
  body.messages.length === 1 &&
  body.messages[0]?.role === 'user' &&
  typeof body.messages[0]?.content === 'string';

// The numbered lines after a prompt's heading, as `index: title`.
function candidates(prompt: string, heading: string, line: RegExp) {
  const list = prompt.slice(prompt.indexOf(heading) + heading.length);
  return [...list.matchAll(line)].map((match) => ({ index: Number(match[1]), title: match[2]!.trim() }));
}

/**
 * The content API's `/ai/completion` with the relate presets, answering only a request the real one accepts. It plays
 * the model: recall keeps the candidates `related` names by title, and rerank explains each with its text there.
 * `urls` holds every address the app sent anything to, so a test sees a request to any other endpoint.
 */
export function fakeRelate(firebase: FakeFirebase, related: Record<string, string>) {
  const fake = { sent: [] as RelateRequest[], urls: [] as string[], fail: undefined as number | undefined };

  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    fake.urls.push(url);
    init.signal?.throwIfAborted();
    if (init.method !== 'POST' || url !== `${contentApiUrl}/ai/completion`) {
      throw new Error(`The fake content API has no ${init.method ?? 'GET'} ${url}`);
    }
    const headers = new Headers(init.headers);
    if (!firebase.verifyIdToken(headers.get('X-USER-AUTH') ?? '')) return json(401, { error: 'Unauthorized' });
    const body = JSON.parse(String(init.body ?? 'null'));
    if (headers.get('Content-Type') !== 'application/json' || !isRelate(body)) return json(400, { error: 'Bad request' });
    fake.sent.push(body);
    if (fake.fail) return json(fake.fail, { error: 'The AI reply could not be used.' });

    const prompt = body.messages[0]!.content;
    if (body.preset === 'relate-recall') {
      const titles = candidates(prompt, 'Candidate notes (title only):\n', /^(\d+): (.+)$/gm);
      return json(200, { text: JSON.stringify({ indices: titles.filter(({ title }) => title in related).map(({ index }) => index) }) });
    }
    const notes = candidates(prompt, 'Candidate notes:\n', /^(\d+): ### (.+)$/gm);
    const matches = notes
      .filter(({ title }) => title in related)
      .map(({ index, title }) => ({ index, relationType: 'same_domain', confidence: 0.9, explanation: related[title] }));
    return json(200, { text: JSON.stringify({ matches }) });
  });

  return fake;
}
