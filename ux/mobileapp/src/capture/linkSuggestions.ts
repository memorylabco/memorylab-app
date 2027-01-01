import type { NoteRef } from '@memorylab/core';
import { findRelatedNotes, getDocument, type Database, type Request } from '@memorylab/storage';

import { titleOf } from '@/notes/notes';

export type LinkedNote = NoteRef;

const NOTE_LINK = /\[\[([^\]|]+)\|([^\]]+)\]\]/g;

/** The resolved links in a note's markdown, in order and without repeats. */
export function linkedNotes(markdown: string): LinkedNote[] {
  const seen = new Map<string, LinkedNote>();
  for (const [, id, title] of markdown.matchAll(NOTE_LINK)) if (!seen.has(id)) seen.set(id, { id, title });
  return [...seen.values()];
}

const MAX_SUGGESTIONS = 3;

/** The user's notes nearest in meaning to the note, nearest first, leaving out itself, those it links to and those not on the phone. */
export async function suggestLinks(
  db: Database,
  userId: string,
  note: { id?: string; title: string; content: string },
  send: Request,
  signal?: AbortSignal,
  most = MAX_SUGGESTIONS,
): Promise<LinkedNote[]> {
  const exclude = linkedNotes(note.content).map(({ id }) => id);
  const found = await findRelatedNotes(send, { noteId: note.id, title: note.title, content: note.content, exclude }, signal);
  const suggested: LinkedNote[] = [];
  for (const { id } of found) {
    const doc = getDocument(db, userId, id);
    if (doc?.contentType === 'note' && doc.isArchived !== true) suggested.push({ id, title: titleOf(doc) });
    if (suggested.length === most) break;
  }
  return suggested;
}
