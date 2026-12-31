/** A note id the content API's vector search finds for a query, nearest first. */
export type Nearest = (query: { title?: string; content?: string }) => string[];

export type RelatedQuery = { noteId?: string; title?: string; content?: string; exclude?: string[]; count?: number };

const isString = (value: unknown): value is string => typeof value === 'string';

const isQuery = (body: any): body is RelatedQuery =>
  typeof body === 'object' &&
  body !== null &&
  (isString(body.title) || isString(body.content) || (isString(body.noteId) && body.noteId !== '')) &&
  [body.noteId, body.title, body.content].every((field) => field === undefined || isString(field)) &&
  (body.exclude === undefined || (Array.isArray(body.exclude) && body.exclude.every(isString))) &&
  (body.count === undefined || (Number.isInteger(body.count) && body.count >= 1 && body.count <= 50));

/**
 * The content API's `POST /notes/related`, answering only a request the real one accepts: 400 to a query it refuses,
 * and otherwise the nearest notes but the note asked about and those excluded, at most `count`, 10 when left out.
 * `status` answers with that status instead, 404 being a server with the graph off.
 */
export function fakeRelatedEndpoint() {
  const fake = {
    nearest: (() => []) as Nearest,
    status: undefined as number | undefined,
    sent: [] as RelatedQuery[],
    async fetch(init: RequestInit): Promise<Response> {
      init.signal?.throwIfAborted();
      const body = JSON.parse(String(init.body ?? 'null'));
      const contentType = new Headers(init.headers).get('content-type');
      if (init.method !== 'POST' || contentType !== 'application/json' || !isQuery(body)) {
        return Response.json({ error: 'A noteId, or a title or content, is required.' }, { status: 400 });
      }
      fake.sent.push(body);
      if (fake.status === 404) return Response.json({ error: 'Related notes are off on this server.' }, { status: 404 });
      if (fake.status) return new Response(null, { status: fake.status });
      const left = new Set([...(body.exclude ?? []), ...(body.noteId ? [body.noteId] : [])]);
      const notes = fake
        .nearest(body)
        .filter((id) => !left.has(id))
        .slice(0, body.count ?? 10)
        .map((id, at) => ({ id, similarity: 0.9 - at / 100 }));
      return Response.json({ notes });
    },
  };
  return fake;
}
