import { fileNewNote, type SuggestedFiling } from '@memorylab/core';
import { aiMode, getDocument, tags as knownTags, updateDocument, type Database } from '@memorylab/storage';

import { tagsOf } from '../notes/details/fields';
import { changedSubstantially, noteWords, type NoteText } from './noteWords';

/** What the person decided about a new note's filing while it was open. */
export type Decided = { deckChosen: boolean; settled: { deckIds: string[]; tags: string[] } };

const text = (value: unknown) => (typeof value === 'string' ? value : '');

/**
 * Files a new note its writer has left, as its page would have, with the deck and tags the AI suggested for the text
 * `asked`. A note deleted, archived or rewritten since is left alone.
 */
export function fileLeftNote(db: Database, userId: string, id: string, asked: NoteText, suggested: SuggestedFiling, decided: Decided): void {
  const note = getDocument(db, userId, id);
  if (!note || note.isArchived === true) return;
  if (changedSubstantially(noteWords(asked), noteWords({ title: text(note.title), content: text(note.content) }))) return;
  const deck = suggested.deckId === null ? undefined : getDocument(db, userId, suggested.deckId);
  const tags = tagsOf(note);
  const { apply } = fileNewNote({
    mode: aiMode(db, userId),
    suggested: {
      deckId: deck?.contentType === 'deck' && deck.isArchived !== true ? deck.id : null,
      tags: suggested.tags,
      newTags: suggested.newTags,
    },
    note: { deckId: text(note.topicId) || null, tags },
    ...decided,
    knownTags: knownTags(db, userId),
  });
  if (apply.deckId === undefined && apply.tags.length === 0) return;
  updateDocument(db, userId, id, {
    ...(apply.deckId === undefined ? {} : { topicId: apply.deckId }),
    ...(apply.tags.length === 0 ? {} : { tags: [...tags, ...apply.tags] }),
  });
}
