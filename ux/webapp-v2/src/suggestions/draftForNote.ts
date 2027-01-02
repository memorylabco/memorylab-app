import { CARD_WORDS, draftCard, noteWords, takesDraft, type Card, type NoteText } from '@memorylab/core';

import type { AuthorisedFetch } from '../auth/authorisedFetch';
import type { Storage } from '../storage/storage';

/**
 * Gives a saved note with no card the one the AI drafts for its text, or the one already asked for, if the note can
 * still take it once it comes. Nobody is told when that fails, and the note stays as it was saved.
 */
export async function draftForNote(
  storage: Storage,
  send: AuthorisedFetch,
  userId: string,
  id: string,
  note: NoteText,
  asked?: Promise<Card | null>,
): Promise<void> {
  try {
    if (!asked) {
      if (noteWords(note).length < CARD_WORDS.fewest) return;
      const stored = await storage.read('getDocument', userId, id);
      if (!stored || stored.isArchived === true || !takesDraft(stored)) return;
    }
    const card = await (asked ?? draftCard(send, { noteId: id, ...note }, 'pick'));
    await storage.write('keepDraft', userId, id, note, card);
  } catch {
    // The note is saved without it.
  }
}
