import type { NoteRef } from '@memorylab/core';

/** What the AI suggests for a note. Only a new note's deck and tags are ever saved without the user picking them. */
export type PanelSuggestions = {
  deckId?: string | null;
  tags?: string[];
  /** The note's own links, and the related notes it could link to. */
  links?: { linked: NoteRef[]; related: NoteRef[]; onLink: (note: NoteRef) => void };
};
