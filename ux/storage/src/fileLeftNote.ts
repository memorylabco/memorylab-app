import { changedSubstantially, fileNewNote, noteWords, type NoteText, type SettledFiling, type NewNoteFiling, type SuggestedFiling } from '@memorylab/core';

import { aiMode } from './aiMode';
import { getDocument, removedTags, tags as knownTags, updateDocument } from './content';
import type { Database } from './database';

/** What the person decided about a new note's filing while it was open. */
export type Decided = { deckChosen: boolean; settled: SettledFiling };

const nothing: NewNoteFiling['apply'] = { tags: [] };

const text = (value: unknown) => (typeof value === 'string' ? value : '');

/**
 * Files a new note its writer has left, as the screen it was written on would have, with the deck and tags the AI suggested for the text
 * `asked`. A note deleted, archived or rewritten since is left alone. Returns the deck it gave the note, if any, and
 * the tags it added.
 */
export function fileLeftNote(db: Database, userId: string, id: string, asked: NoteText, suggested: SuggestedFiling, decided: Decided): NewNoteFiling['apply'] {
  const note = getDocument(db, userId, id);
  if (!note || note.isArchived === true) return nothing;
  if (changedSubstantially(noteWords(asked), noteWords({ title: text(note.title), content: text(note.content) }))) return nothing;
  const deck = suggested.deckId === null ? undefined : getDocument(db, userId, suggested.deckId);
  const tags = Array.isArray(note.tags) ? note.tags.filter((tag): tag is string => typeof tag === 'string') : [];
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
    removedTags: removedTags(db, userId),
  });
  if (apply.deckId === undefined && apply.tags.length === 0) return nothing;
  updateDocument(db, userId, id, {
    ...(apply.deckId === undefined ? {} : { topicId: apply.deckId }),
    ...(apply.tags.length === 0 ? {} : { tags: [...tags, ...apply.tags] }),
  });
  return apply;
}
