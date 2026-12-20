import type { Ai } from '@memorylab/agent/ai';
import type { NoteRef } from '@memorylab/core';
import type { Editor } from '@tiptap/react';

import { wrapWithBrackets } from '../editor/noteLink';
import { relatedByMeaning } from '../linkPicker/notes';
import type { Storage } from '../storage/storage';

const NOTE_LINK = /\[\[([^\]|]+)\|([^\]]+)\]\]/g;

/** The resolved links in a note's markdown, in order and without repeats. */
export function linkedNotes(markdown: string): NoteRef[] {
  const seen = new Map<string, NoteRef>();
  for (const [, id, title] of markdown.matchAll(NOTE_LINK)) if (!seen.has(id!)) seen.set(id!, { id: id!, title: title! });
  return [...seen.values()];
}

/**
 * The user's notes related to the one being written, by the relate presets. The note itself is no candidate, and
 * storage leaves out deleted and archived notes.
 */
export async function suggestLinks(
  storage: Storage,
  userId: string,
  noteId: string,
  note: { title: string; content: string },
  ai: Ai,
  signal: AbortSignal,
): Promise<NoteRef[]> {
  const notes = (await storage.read('allNotes', userId)).filter((doc) => doc.id !== noteId);
  signal.throwIfAborted();
  const sent: Ai = { ...ai, complete: (options) => ai.complete(options, signal) };
  return (await relatedByMeaning(sent, note, notes)).map(({ id, title }) => ({ id, title }));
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
