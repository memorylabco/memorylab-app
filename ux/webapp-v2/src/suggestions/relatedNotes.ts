import type { NoteRef } from '@memorylab/core';
import { findRelatedNotes, type RelatedNote } from '@memorylab/storage';
import type { Editor } from '@tiptap/react';

import type { AuthorisedFetch } from '../auth/authorisedFetch';
import { wrapWithBrackets } from '../editor/noteLink';
import { noteTitle } from '../linkPicker/notes';
import type { Storage } from '../storage/storage';

const NOTE_LINK = /\[\[([^\]|]+)\|([^\]]+)\]\]/g;

/** The resolved links in a note's markdown, in order and without repeats. */
export function linkedNotes(markdown: string): NoteRef[] {
  const seen = new Map<string, NoteRef>();
  for (const [, id, title] of markdown.matchAll(NOTE_LINK)) if (!seen.has(id!)) seen.set(id!, { id: id!, title: title! });
  return [...seen.values()];
}

/** Asks the content API for the notes nearest in meaning to the note being written, but those it links to. */
export function nearestNotes(
  send: AuthorisedFetch,
  noteId: string,
  { title, content }: { title: string; content: string },
  signal?: AbortSignal,
): Promise<RelatedNote[]> {
  const exclude = linkedNotes(content).map(({ id }) => id);
  return findRelatedNotes(send, { noteId, title, content, exclude }, signal);
}

/**
 * The user's notes nearest in meaning to the one being written, nearest first. The server can return a note archived
 * or deleted since its last pass, which storage leaves out.
 */
export async function suggestLinks(
  storage: Storage,
  userId: string,
  noteId: string,
  note: { title: string; content: string },
  send: AuthorisedFetch,
  signal: AbortSignal,
): Promise<NoteRef[]> {
  const nearest = await nearestNotes(send, noteId, note, signal);
  const notes = new Map((await storage.read('allNotes', userId)).map((doc) => [doc.id, doc]));
  signal.throwIfAborted();
  return nearest.flatMap(({ id }) => {
    const doc = notes.get(id);
    return doc ? [{ id, title: noteTitle(doc) }] : [];
  });
}

/** Adds a link to another note at the end of the note, as the phone does. */
export function insertNoteLink(editor: Editor, { id, title }: NoteRef) {
  const { doc } = editor.state;
  const last = doc.lastChild;
  const link = wrapWithBrackets([{ type: 'text', text: title }], id);
  if (last?.type.name === 'paragraph') {
    const spaced = last.textContent && !/\s$/.test(last.textContent) ? [{ type: 'text', text: ' ' }, ...link] : link;
    editor.commands.insertContentAt(doc.content.size - 1, spaced);
  } else {
    editor.commands.insertContentAt(doc.content.size, { type: 'paragraph', content: link });
  }
}
