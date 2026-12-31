import type { NoteRef } from '@memorylab/core';
import type { RefObject } from 'react';

import type { Decided } from '../../suggestions/fileLeftNote';

/** What the AI suggests for a note. Only a new note's deck and tags are ever saved without the user picking them. */
export type PanelSuggestions = {
  deckId?: string | null;
  tags?: string[];
  newTags?: string[];
  /** Kept up to date with what the person decides, for filing the note once they leave it. */
  decided?: RefObject<Decided>;
  /** The note's own links, and the related notes it could link to. */
  links?: { linked: NoteRef[]; related: NoteRef[]; onLink: (note: NoteRef) => void };
};
