import type { AiMode } from './aiMode';

/** A deck and tags for a note, the deck null for none. */
export type Filing = { deckId: string | null; tags: string[] };

/** What to write to a new note now, and what to ask the person about. */
export type NewNoteFiling = {
  apply: { deckId?: string; tags: string[] };
  ask: { deckId?: string; tags: string[] };
};

const folded = (tag: string) => tag.trim().toLowerCase();

/**
 * What becomes of the deck and tags the AI suggests for a new note: Autopilot applies them and Copilot asks first.
 * `deckChosen` is whether the person picked the note's deck themselves, and `settled` holds the decks and tags already
 * applied, declined or removed from the note, none of which is offered again.
 */
export function fileNewNote({
  mode,
  suggested,
  note,
  deckChosen,
  settled,
}: {
  mode: AiMode;
  suggested: Filing;
  note: Filing;
  deckChosen: boolean;
  settled: { deckIds: string[]; tags: string[] };
}): NewNoteFiling {
  const deckId =
    suggested.deckId !== null && note.deckId === null && !deckChosen && !settled.deckIds.includes(suggested.deckId)
      ? suggested.deckId
      : undefined;
  const taken = new Set([...note.tags, ...settled.tags].map(folded));
  const tags = suggested.tags.filter((tag) => {
    if (taken.has(folded(tag))) return false;
    taken.add(folded(tag));
    return true;
  });
  const offered = { ...(deckId === undefined ? {} : { deckId }), tags };
  const none = { tags: [] };
  return mode === 'autopilot' ? { apply: offered, ask: none } : { apply: none, ask: offered };
}
