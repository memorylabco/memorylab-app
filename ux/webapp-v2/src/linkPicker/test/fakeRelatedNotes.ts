import type { RelatedNotesQuery } from '@memorylab/storage';
import { vi } from 'vitest';

import { contentApiUrl } from '../../auth/config';
import type { FakeFirebase } from '../../test/fakeFirebase';
import { relatedNotesReply, type Nearest } from '../../test/relatedNotesReply';

/**
 * The content API's `/notes/related`, answering only a request the real one accepts, with `nearest` as its vector
 * search. `urls` holds every address the app sent anything to, so a test sees a request to any other endpoint.
 */
export function fakeRelatedNotes(firebase: FakeFirebase, nearest: Nearest) {
  const fake = { sent: [] as RelatedNotesQuery[], urls: [] as string[], fail: undefined as number | undefined };

  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    fake.urls.push(url);
    init.signal?.throwIfAborted();
    if (init.method !== 'POST' || url !== `${contentApiUrl}/notes/related`) {
      throw new Error(`The fake content API has no ${init.method ?? 'GET'} ${url}`);
    }
    const headers = new Headers(init.headers);
    if (!firebase.verifyIdToken(headers.get('X-USER-AUTH') ?? '')) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (headers.get('Content-Type') !== 'application/json') return Response.json({ error: 'Bad request' }, { status: 400 });
    const body = JSON.parse(String(init.body ?? 'null'));
    fake.sent.push(body);
    return relatedNotesReply(body, nearest, fake.fail);
  });

  return fake;
}
