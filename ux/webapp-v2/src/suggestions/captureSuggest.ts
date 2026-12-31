import { stripNoteLinks } from '@memorylab/core';

import type { AuthorisedFetch } from '../auth/authorisedFetch';

export type DraftedFlashcard = { front: string; back: string; hint: string };
export type DraftedCloze = { title: string; text: string };

export type CaptureSuggestion = {
  flashcard: DraftedFlashcard | null;
  cloze: DraftedCloze | null;
  deckId: string | null;
  tags: string[];
  /** Up to two tags the person doesn't have, when they were asked for and none of theirs fits. */
  newTags: string[];
};

export type CaptureInput = {
  /** The card to draft, when one is wanted. */
  kind?: 'flashcard' | 'cloze';
  title: string;
  content: string;
  decks: { id: string; title: string }[];
  tags: string[];
  /** The note asked about, which the API leaves out of the notes nearest it, as it may already hold the note. */
  noteId?: string;
  suggestNewTags?: boolean;
};

const isString = (value: unknown): value is string => typeof value === 'string';

/**
 * Asks the content API's capture-suggest preset, as the phone does, for a deck and tags for the note, and a card of
 * the kind asked for, if any. The API returns only a deck id and tags it was sent, besides any new tags asked for.
 */
export async function suggestForCapture(
  send: AuthorisedFetch,
  input: CaptureInput,
  signal: AbortSignal,
): Promise<CaptureSuggestion> {
  const response = await send('/ai/completion', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ preset: 'capture-suggest', capture: { ...input, content: stripNoteLinks(input.content) } }),
    signal,
  });
  if (!response.ok) throw new Error(`capture-suggest failed with ${response.status}`);
  const { text } = (await response.json()) as { text?: unknown };
  const reply = JSON.parse(isString(text) ? text : 'null') as Record<string, any> | null;
  const { flashcard, cloze } = reply ?? {};
  return {
    flashcard:
      isString(flashcard?.front) && isString(flashcard?.back)
        ? { front: flashcard.front, back: flashcard.back, hint: isString(flashcard.hint) ? flashcard.hint : '' }
        : null,
    cloze: isString(cloze?.text) ? { title: isString(cloze.title) ? cloze.title : '', text: cloze.text } : null,
    deckId: isString(reply?.deckId) ? reply.deckId : null,
    tags: Array.isArray(reply?.tags) ? reply.tags.filter(isString) : [],
    newTags: Array.isArray(reply?.newTags) ? reply.newTags.filter(isString) : [],
  };
}
