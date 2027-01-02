import { type CaptureMethod, type Card, type Cloze, type Flashcard } from '@memorylab/core';

/** What was selected on a page, and what the AI is sent to understand it. `url` is missing for a page that isn't on the web. */
export type PageSelection = { selection: string; before: string; after: string; pageTitle: string; url?: string };

export type Deck = { id: string; title: string };

/** A note the AI or the person wrote, with its cards as a stored note holds them. Its id is chosen before it is saved, so saving it twice makes one note. */
export type Draft = {
  id: string;
  createdAt: number;
  page?: PageSelection;
  captureMethod: CaptureMethod;
  title: string;
  /** What the note says of the selection, as plain text. */
  explanation: string;
  content: string;
  deck: Deck | null;
  flashcard?: Flashcard;
  cloze?: Cloze;
  draftedCard?: Card;
  /** How many times the AI rewrote its exercise. */
  exerciseRewrites?: number;
};
