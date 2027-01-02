import { CARD_WORDS, draftCard, noteWords, takesDraft, type NoteText } from '@memorylab/core';
import { getDocument, keepDraft } from '@memorylab/storage';

import { appDatabase } from '@/storage/appDatabase';
import type { useWrite } from '@/storage/useContent';

/**
 * Gives a saved note with no card the one the AI drafts for its text, if the note can still take it once it comes.
 * Nobody is told when that fails, and the note stays as it was saved.
 */
export async function draftForNote(
  fetch: (path: string, init: RequestInit) => Promise<Response>,
  write: ReturnType<typeof useWrite>,
  userId: string,
  id: string,
  note: NoteText,
): Promise<void> {
  try {
    const stored = getDocument(appDatabase(), userId, id);
    if (!stored || !takesDraft(stored) || noteWords(note).length < CARD_WORDS.fewest) return;
    const card = await draftCard(fetch, { noteId: id, ...note }, 'pick');
    write((db, userId) => keepDraft(db, userId, id, note, card));
  } catch {
    // The note is saved without it.
  }
}
