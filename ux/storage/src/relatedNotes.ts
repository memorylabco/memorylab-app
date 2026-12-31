import type { Request } from './sync';

export type RelatedNotesQuery = {
  noteId?: string;
  title?: string;
  content?: string;
  exclude?: string[];
  count?: number;
};

export type RelatedNote = { id: string; similarity: number };

const isRelatedNote = (note: any): note is RelatedNote => typeof note?.id === 'string' && typeof note.similarity === 'number';

/**
 * The person's notes nearest in meaning to a note, or to the title and content given, nearest first, as the content
 * API finds them. A server with related notes off finds none.
 */
export async function findRelatedNotes(send: Request, query: RelatedNotesQuery, signal?: AbortSignal): Promise<RelatedNote[]> {
  return (await findRelatedNotesIfOn(send, query, signal)) ?? [];
}

/** The notes `findRelatedNotes` finds, or null while the server has related notes off. */
export async function findRelatedNotesIfOn(
  send: Request,
  query: RelatedNotesQuery,
  signal?: AbortSignal,
): Promise<RelatedNote[] | null> {
  const response = await send('/notes/related', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(query),
    signal,
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`/notes/related failed with ${response.status}`);
  const { notes } = (await response.json()) as { notes?: unknown };
  return Array.isArray(notes) ? notes.filter(isRelatedNote).map(({ id, similarity }) => ({ id, similarity })) : [];
}
