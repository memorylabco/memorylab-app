import { useState } from 'react';
import { Button } from 'webapp-v2/src/components/Button';
import { ChevronDownIcon } from 'webapp-v2/src/components/icons';
import { Popover } from 'webapp-v2/src/components/Popover';
import { DeckChoices, ungrouped } from 'webapp-v2/src/notes/details/choices';
import 'webapp-v2/src/notes/details/NoteDetails.css';
import type { Deck } from './draft';
import './saving.css';

/** A note's deck, which opens to the person's decks, listed when it is first opened. */
export function DeckPicker({ deck, list, disabled, onChoose }: { deck: Deck | null; list: () => Promise<Deck[]>; disabled: boolean; onChoose: (deck: Deck | null) => void }) {
  const [open, setOpen] = useState(false);
  const [decks, setDecks] = useState<Deck[] | 'loading' | 'failed'>('loading');
  const title = deck?.title ?? ungrouped.title;

  const load = () => {
    setDecks('loading');
    list().then(setDecks, () => setDecks('failed'));
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next && !Array.isArray(decks)) load();
      }}
      title="Deck"
      align="start"
      trigger={
        <button type="button" className="note-deck" aria-label={`Deck: ${title}`} disabled={disabled}>
          <span className="saved-deck-name">{title}</span>
          <ChevronDownIcon size={14} />
        </button>
      }
    >
      {decks === 'loading' && <p className="saved-decks-message">Loading your decks…</p>}
      {decks === 'failed' && (
        <p className="saved-decks-message" role="alert">
          Memory Lab couldn’t load your decks.{' '}
          <Button size="sm" onClick={load}>
            Try again
          </Button>
        </p>
      )}
      {Array.isArray(decks) && (
        <DeckChoices
          choices={[ungrouped, ...decks]}
          onChoose={({ id, title }) => {
            setOpen(false);
            if (id !== (deck?.id ?? null)) onChoose(id === null ? null : { id, title });
          }}
        />
      )}
    </Popover>
  );
}
