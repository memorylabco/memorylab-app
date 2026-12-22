import type { AiMode } from './aiMode';

/** A deck and tags for a note, the deck null for none. */
export type Filing = { deckId: string | null; tags: string[] };

/** What to write to a new note now, and what to ask the person about. */
export type NewNoteFiling = {
  apply: { deckId?: string; tags: string[] };
  ask: { deckId?: string; tags: string[] };
};

export function fileNewNote(_: {
  mode: AiMode;
  suggested: Filing;
  note: Filing;
  deckChosen: boolean;
  settled: { deckIds: string[]; tags: string[] };
}): NewNoteFiling {
  return { apply: { tags: [] }, ask: { tags: [] } };
}
