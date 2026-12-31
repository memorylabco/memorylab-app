import type { AiMode } from './aiMode';
import { foldedTag, tagsToSuggest } from './newTags';

/** A deck and tags for a note, the deck null for none. */
export type Filing = { deckId: string | null; tags: string[] };

/** What the AI suggests for a note, with new tags for when none of the person's fits. */
export type SuggestedFiling = Filing & { newTags: string[] };

/** What to write to a new note now, and what to ask the person about. */
export type NewNoteFiling = {
  apply: { deckId?: string; tags: string[] };
  ask: { deckId?: string; tags: string[] };
};

/**
 * What becomes of the deck and tags the AI suggests for a new note: Autopilot applies them and Copilot asks first.
 * `deckChosen` is whether the person picked the note's deck themselves, and `settled` holds the decks and tags already
 * applied, declined or removed from the note, none of which is offered again. A tag not in `knownTags` is offered only
 * as a new one, when none of those fits.
 */
export function fileNewNote({
  mode,
  suggested,
  note,
  deckChosen,
  settled,
  knownTags,
}: {
  mode: AiMode;
  suggested: SuggestedFiling;
  note: Filing;
  deckChosen: boolean;
  settled: { deckIds: string[]; tags: string[] };
  knownTags: string[];
}): NewNoteFiling {
  const deckId =
    suggested.deckId !== null && note.deckId === null && !deckChosen && !settled.deckIds.includes(suggested.deckId)
      ? suggested.deckId
      : undefined;
  const taken = new Set([...note.tags, ...settled.tags].map(foldedTag));
  const tags = tagsToSuggest({ suggested, knownTags, noteTags: note.tags, decided: settled.tags }).filter((tag) => {
    if (taken.has(foldedTag(tag))) return false;
    taken.add(foldedTag(tag));
    return true;
  });
  const offered = { ...(deckId === undefined ? {} : { deckId }), tags };
  const none = { tags: [] };
  return mode === 'autopilot' ? { apply: offered, ask: none } : { apply: none, ask: offered };
}
