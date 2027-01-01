import { stripNoteLinks, type SuggestedFiling } from '@memorylab/core';

export type CaptureSuggestion = SuggestedFiling;

export type CaptureInput = {
  /** The note's id, which leaves it out of the notes its deck is picked from. */
  noteId?: string;
  title: string;
  content: string;
  decks: { id: string; title: string }[];
  tags: string[];
  suggestNewTags?: boolean;
};

type Fetch = (path: string, init: RequestInit) => Promise<Response>;

const isString = (value: unknown): value is string => typeof value === 'string';

const titled = (title: string) => (title.trim() ? title : 'Untitled deck');

/** Asks the content API's capture-suggest preset for a deck and tags for the note, new ones if asked for and none sent fits, and no card. */
export async function suggestForCapture(fetch: Fetch, input: CaptureInput, signal: AbortSignal): Promise<CaptureSuggestion> {
  const response = await fetch('/ai/completion', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      preset: 'capture-suggest',
      capture: {
        ...input,
        content: stripNoteLinks(input.content),
        // In v2's order, as the content API reads only the first decks.
        decks: input.decks.map(({ id, title }) => ({ id, title: titled(title) })).sort((a, b) => a.title.localeCompare(b.title)),
      },
    }),
    signal,
  });
  if (!response.ok) throw new Error(`capture-suggest failed with ${response.status}`);
  const { text } = (await response.json()) as { text?: unknown };
  const reply = JSON.parse(isString(text) ? text : 'null') as Record<string, unknown> | null;
  return {
    deckId: isString(reply?.deckId) ? reply.deckId : null,
    tags: Array.isArray(reply?.tags) ? reply.tags.filter(isString) : [],
    newTags: Array.isArray(reply?.newTags) ? reply.newTags.filter(isString) : [],
  };
}
