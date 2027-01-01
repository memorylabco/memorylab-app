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
  /** The new tags on offer, to keep in `settled` as the person or Autopilot decides on anything. */
  newTags: string[];
};

/**
 * The decks and tags already applied to a new note, declined for it or removed from it, and the new tags that were on
 * offer as they were.
 */
export type SettledFiling = { deckIds: string[]; tags: string[]; newTags: string[] };

export const nothingSettled: SettledFiling = { deckIds: [], tags: [], newTags: [] };

/**
 * What becomes of the deck and tags the AI suggests for a new note: Autopilot applies them and Copilot asks first.
 * `deckChosen` is whether the person picked the note's deck themselves, and nothing in `settled` is offered again. A tag
 * not in `knownTags` is offered only as a new one, when none of those fits and it isn't in `removedTags`, those the
 * person took off all their notes.
 */
export function fileNewNote({
  mode,
  suggested,
  note,
  deckChosen,
  settled,
  knownTags,
  removedTags,
}: {
  mode: AiMode;
  suggested: SuggestedFiling;
  note: Filing;
  deckChosen: boolean;
  settled: SettledFiling;
  knownTags: string[];
  removedTags: string[];
}): NewNoteFiling {
  const deckId =
    suggested.deckId !== null && note.deckId === null && !deckChosen && !settled.deckIds.includes(suggested.deckId)
      ? suggested.deckId
      : undefined;
  const taken = new Set([...note.tags, ...settled.tags].map(foldedTag));
  const suggestion = tagsToSuggest({
    suggested,
    knownTags,
    removedTags,
    noteTags: note.tags,
    decided: settled.tags,
    offered: settled.newTags,
  });
  const tags = suggestion.tags.filter((tag) => {
    if (taken.has(foldedTag(tag))) return false;
    taken.add(foldedTag(tag));
    return true;
  });
  const offered = { ...(deckId === undefined ? {} : { deckId }), tags };
  const none = { tags: [] };
  const newTags = suggestion.offered;
  return mode === 'autopilot' ? { apply: offered, ask: none, newTags } : { apply: none, ask: offered, newTags };
}
