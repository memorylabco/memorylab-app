import { describe, expect, test } from 'vitest';

import { findRelatedNotes, findRelatedNotesIfOn } from './relatedNotes';
import type { Request } from './sync';

type Sent = { path: string; method?: string; contentType: string | null; body: unknown; signal?: AbortSignal | null };

/**
 * The content API's `POST /notes/related`, answering only a request the real one accepts: a body with a noteId, or a
 * title or content. `status` answers with that status instead, as while the graph is off (404).
 */
function relatedEndpoint(notes: unknown[], status = 200) {
  const sent: Sent[] = [];
  const send: Request = async (path, init) => {
    const contentType = new Headers(init.headers).get('content-type');
    const body = JSON.parse(String(init.body ?? 'null'));
    sent.push({ path, method: init.method, contentType, body, signal: init.signal });
    if (path !== '/notes/related' || init.method !== 'POST') return Response.json({ error: 'Not found' }, { status: 404 });
    if (contentType !== 'application/json' || !(body?.noteId || 'title' in body || 'content' in body)) {
      return Response.json({ error: 'A noteId, or a title or content, is required.' }, { status: 400 });
    }
    if (status !== 200) return Response.json({ error: 'Related notes are off on this server.' }, { status });
    return Response.json({ notes });
  };
  return { send, sent };
}

describe('finding related notes', () => {
  test('sends the query and returns the notes nearest first, as the server ranked them', async () => {
    const api = relatedEndpoint([
      { id: 'n4', similarity: 0.82 },
      { id: 'n3', similarity: 0.61 },
    ]);
    const signal = new AbortController().signal;
    const query = { noteId: 'n1', title: 'Krebs', content: 'Acetyl-CoA joins oxaloacetate.', exclude: ['n5'], count: 5 };

    const notes = await findRelatedNotes(api.send, query, signal);

    expect(notes).toEqual([
      { id: 'n4', similarity: 0.82 },
      { id: 'n3', similarity: 0.61 },
    ]);
    expect(api.sent).toEqual([{ path: '/notes/related', method: 'POST', contentType: 'application/json', body: query, signal }]);
  });

  test('finds none while the server has related notes off', async () => {
    const api = relatedEndpoint([{ id: 'n4', similarity: 0.82 }], 404);

    expect(await findRelatedNotes(api.send, { title: 'Krebs' })).toEqual([]);
  });

  test('tells a server with related notes off from one that finds none', async () => {
    const off = relatedEndpoint([], 404);
    const on = relatedEndpoint([]);

    expect(await findRelatedNotesIfOn(off.send, { title: 'Krebs' })).toBeNull();
    expect(await findRelatedNotesIfOn(on.send, { title: 'Krebs' })).toEqual([]);
  });

  test('fails when the server does', async () => {
    const api = relatedEndpoint([], 500);

    await expect(findRelatedNotes(api.send, { title: 'Krebs' })).rejects.toThrow(/500/);
  });

  test('leaves out a returned note without an id or a similarity', async () => {
    const api = relatedEndpoint([{ id: 'n4', similarity: 0.82 }, { id: 'n3' }, { similarity: 0.5 }, null, { id: 7, similarity: 0.4 }]);

    expect(await findRelatedNotes(api.send, { noteId: 'n1' })).toEqual([{ id: 'n4', similarity: 0.82 }]);
  });
});
