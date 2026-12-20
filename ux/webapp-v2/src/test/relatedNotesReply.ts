import type { RelatedNotesQuery } from '@memorylab/storage';

/** The ids of the person's notes on the server, nearest in meaning to a query first, as its vector search ranks them. */
export type Nearest = (query: RelatedNotesQuery) => string[];

const isString = (value: unknown): value is string => typeof value === 'string';

const isQuery = (body: any): body is RelatedNotesQuery =>
  typeof body === 'object' &&
  body !== null &&
  (isString(body.title) || isString(body.content) || (isString(body.noteId) && body.noteId !== '')) &&
  [body.noteId, body.title, body.content].every((field) => field === undefined || isString(field)) &&
  (body.exclude === undefined || (Array.isArray(body.exclude) && body.exclude.every(isString))) &&
  (body.count === undefined || (Number.isInteger(body.count) && body.count >= 1 && body.count <= 50));

/**
 * The content API's `POST /notes/related` reply to a signed-in person's request body, as the real one answers: 400
 * to a query it refuses, and otherwise the nearest notes but the note asked about and those excluded, at most `count`
 * of them, 10 when left out. `status` answers with that status instead, 404 being a server with the graph off.
 */
export function relatedNotesReply(body: unknown, nearest: Nearest, status?: number): Response {
  if (!isQuery(body)) return Response.json({ error: 'A noteId, or a title or content, is required.' }, { status: 400 });
  if (status === 404) return Response.json({ error: 'Related notes are off on this server.' }, { status });
  if (status) return new Response(null, { status });
  const left = new Set([...(body.exclude ?? []), ...(body.noteId ? [body.noteId] : [])]);
  const notes = nearest(body)
    .filter((id) => !left.has(id))
    .slice(0, body.count ?? 10)
    .map((id, at) => ({ id, similarity: 0.9 - at / 100 }));
  return Response.json({ notes });
}
