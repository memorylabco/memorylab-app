import type { NoteRef } from '@memorylab/core';

import type { CardKind, Cloze, Flashcard } from './fields';

/** Drafts a card of the kind asked for from the note on screen, or answers null. */
export type DraftCard = (kind: CardKind, signal: AbortSignal) => Promise<Flashcard | Cloze | null>;

/** What the AI suggests for a note. Only a new note's deck and tags are ever saved without the user picking them. */
export type PanelSuggestions = {
  deckId?: string | null;
  tags?: string[];
  /** The note's own links, and the related notes it could link to. */
  links?: { linked: NoteRef[]; related: NoteRef[]; onLink: (note: NoteRef) => void };
  /** Given only while the AI may draft from the note. */
  draft?: DraftCard;
};
