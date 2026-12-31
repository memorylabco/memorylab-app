import { deckColor, type ContentDocument } from '@memorylab/core';
import { useState } from 'react';

import { Combobox } from '../../components/Combobox';
import { topicPaths } from '../../revision/revision';
import { distinctTags, sameTag } from './fields';
import './choices.css';

export type DeckChoice = { id: string | null; title: string; path?: string; color?: string };

export const ungrouped: DeckChoice = { id: null, title: 'Ungrouped' };

const titleOf = (doc: ContentDocument) =>
  typeof doc.title === 'string' && doc.title.trim() ? doc.title : 'Untitled deck';

/** Ungrouped, then the decks by title, each with its topic path and colour. */
export function deckChoices(decks: ContentDocument[], topics: ContentDocument[]): DeckChoice[] {
  const paths = topicPaths(topics);
  return [
    ungrouped,
    ...decks
      .map((deck) => ({ id: deck.id, title: titleOf(deck), path: paths.get(deck.topicId), color: deckColor(deck) }))
      .sort((a, b) => a.title.localeCompare(b.title)),
  ];
}

/** An archived deck, which no note is moved to, as the deck a note is in. */
export const archivedChoice = (deck: ContentDocument): DeckChoice => ({
  id: deck.id,
  title: `${titleOf(deck)} (archived)`,
  color: deckColor(deck),
});

export function Swatch({ color }: { color?: string }) {
  return (
    <span className="note-deck-swatch" style={color ? { backgroundColor: color } : undefined} aria-hidden="true" />
  );
}

/** A list to find a deck in, or Ungrouped. */
export function DeckChoices({ choices, onChoose }: { choices: DeckChoice[]; onChoose: (choice: DeckChoice) => void }) {
  return (
    <Combobox
      label="Find a deck"
      placeholder="Find a deck"
      inline
      autoFocus
      items={choices}
      itemKey={(choice) => choice.id ?? ''}
      itemLabel={(choice) => choice.title}
      renderItem={(choice) => (
        <span className="note-deck-choice">
          <Swatch color={choice.color} />
          <span className="note-deck-text">
            <span className="note-deck-name">{choice.title}</span>
            {choice.path && (
              <span className="note-deck-path" title={choice.path}>
                {choice.path}
              </span>
            )}
          </span>
        </span>
      )}
      empty="No decks match"
      onChoose={onChoose}
    />
  );
}

/**
 * A list to find one of your tags in, or to create one as typed. A tag matches in any case, so typing one you have
 * offers it rather than a second spelling. `taken` are left out, as a note's own tags are.
 */
export function TagChoices({
  knownTags,
  taken = [],
  takenMessage,
  onChoose,
}: {
  knownTags: string[];
  taken?: string[];
  takenMessage?: string;
  onChoose: (tag: string) => void;
}) {
  const [query, setQuery] = useState('');
  const choices = distinctTags(knownTags).filter((tag) => !taken.some((kept) => sameTag(kept, tag)));
  const typed = query.trim();
  const isTaken = taken.some((tag) => sameTag(tag, typed));

  return (
    <Combobox
      label="Tag"
      placeholder="Find or create a tag"
      inline
      autoFocus
      items={choices}
      itemKey={(tag) => tag}
      itemLabel={(tag) => tag}
      query={query}
      onQueryChange={setQuery}
      empty={isTaken ? takenMessage : 'No other tags yet.'}
      create={typed && !isTaken ? { label: (tag) => `Create tag “${tag}”`, onCreate: onChoose } : undefined}
      onChoose={onChoose}
    />
  );
}
