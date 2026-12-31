import type { Request } from '../sync';

type ServerDocument = { [field: string]: any; id: string; updatedAt: number };

type PushRow = { newDocumentState?: ServerDocument; assumedMasterState?: ServerDocument | null };

type Reply = { status: number; body?: unknown };

// What ContentDto.ClearServerFields strips from a pushed document.
const clientFields = (doc: ServerDocument) =>
  Object.fromEntries(
    Object.entries(doc).filter(([name]) => name !== 'serverEtag' && (!name.startsWith('_') || name === '_deleted')),
  ) as ServerDocument;

// The content API marks a deleted account with a document of this id.
const accountDeletedId = 'account-deleted';

const isObject = (value: unknown) => typeof value === 'object' && value !== null && !Array.isArray(value);

// The API can't read a pull whose fields have other types.
const isPull = (body: any) =>
  isObject(body) &&
  (body.checkpoint == null || (isObject(body.checkpoint) && (body.checkpoint.token == null || typeof body.checkpoint.token === 'string'))) &&
  (body.batchSize === undefined || Number.isInteger(body.batchSize));

/** The user's documents on the content API, which pulls read in save order, as its change feed does. */
export function contentServer(userId: string) {
  let saves = 0;
  const saved = new Map<string, { doc: ServerDocument; etag: string; save: number }>();
  const pulls: { checkpoint?: unknown; batchSize?: number }[] = [];
  const pushes: PushRow[][] = [];

  const copy = (id: string): ServerDocument | undefined => {
    const entry = saved.get(id);
    return entry && { ...structuredClone(entry.doc), serverEtag: entry.etag };
  };

  const write = (doc: ServerDocument) => {
    saves += 1;
    saved.set(doc.id, { doc: structuredClone(doc), etag: `"etag-${saves}"`, save: saves });
  };

  const server = {
    pulls,
    pushes,
    // A page can be shorter than the batch while more is left, or longer, as one transactional batch arrives whole.
    pageSize: undefined as number | undefined,
    /** Saves a document as another client's accepted push would. */
    save(doc: Record<string, unknown> & { id: string }) {
      const previous = saved.get(doc.id)?.doc;
      write({ userId, contentType: 'note', createdAt: 1000, updatedAt: 1000, _deleted: false, ...previous, ...doc });
    },
    get: copy,
    deleteAll() {
      saved.clear();
    },
    pull(body: any): Reply {
      if (body === null) return { status: 400, body: 'Invalid pull request.' };
      if (!isPull(body)) return { status: 500 };
      pulls.push(structuredClone(body));
      const token = body?.checkpoint?.token;
      const after = typeof token === 'string' ? Number(token.replace('save-', '')) : 0;
      const batchSize = server.pageSize ?? Math.min(Math.max(Number(body?.batchSize) || 100, 1), 500);
      const page = [...saved.values()]
        .filter((entry) => entry.save > after)
        .sort((a, b) => a.save - b.save)
        .slice(0, batchSize);
      const last = page.length ? page[page.length - 1].save : after;
      return { status: 200, body: { documents: page.map((entry) => copy(entry.doc.id)), checkpoint: { token: `save-${last}` } } };
    },
    push(body: any): Reply {
      if (!Array.isArray(body)) return { status: 400, body: 'Invalid push request.' };
      if (body.some((row) => row?.newDocumentState?.id === accountDeletedId)) return { status: 400, body: 'That id is reserved.' };
      if (body.some((row) => typeof row?.newDocumentState?.id !== 'string' || !row.newDocumentState.id)) return { status: 500 };
      pushes.push(structuredClone(body));
      const conflicts = [];
      for (const row of body as PushRow[]) {
        const next = { ...clientFields(row.newDocumentState!), userId };
        const current = saved.get(next.id);
        if (!current) {
          write(next);
        } else if (!row.assumedMasterState || row.assumedMasterState.serverEtag !== current.etag) {
          conflicts.push(copy(next.id));
        } else {
          write({ ...next, createdAt: current.doc.createdAt });
        }
      }
      return { status: 200, body: conflicts };
    },
  };
  return server;
}

export type ContentServer = ReturnType<typeof contentServer>;

/** The connection to the server, which a test can cut or hold. */
export const network = {
  offline: false,
  // A test can hold every reply until it resolves this promise.
  held: undefined as Promise<void> | undefined,
};

/** Sends sync's requests to the server, as an authorised fetch to the content API would. */
export function serverRequest(server: () => ContentServer): Request {
  return async (path, init) => {
    await network.held;
    if (network.offline) throw new TypeError('Network request failed');
    const json = new Headers(init.headers).get('content-type') === 'application/json';
    const body = json && typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    const route = `${init.method} ${path}`;
    const reply =
      route === 'POST /sync/pull' ? server().pull(body) : route === 'POST /sync/push' ? server().push(body) : { status: 404 };
    return new Response(reply.body === undefined ? null : JSON.stringify(reply.body), {
      status: reply.status,
      headers: { 'Content-Type': 'application/json' },
    });
  };
}
