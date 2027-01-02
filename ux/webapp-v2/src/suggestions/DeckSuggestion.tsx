import { useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';

import { filterFrom, type ListedNote } from '../allNotes/allNotesView';
import { AllNotes } from '../allNotes/AllNotes';
import { TurnOnAi } from '../ai/AiOff';
import { useAuth } from '../auth/AuthProvider';
import { ChevronDownIcon, PlusIcon } from '../components/icons';
import { Popover } from '../components/Popover';
import { useToast } from '../components/Toast';
import { DeckChoices, type DeckChoice } from '../notes/details/choices';
import { useStorage } from '../storage/StorageProvider';
import { useDeckSuggestions } from './useDeckSuggestions';
import './DeckSuggestion.css';

const offHint = (
  <>
    AI is off, so it suggests no decks. You can still move notes to a deck yourself. <TurnOnAi />
  </>
);

/** All notes, where the Ungrouped filter offers the AI's deck for each note. */
export function AllNotesWithSuggestions({ headerActions }: { headerActions?: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id ?? '';
  // Another account's notes, still held by the queries until they read again, must never be sent as this one's.
  return <WithSuggestions key={userId} userId={userId} headerActions={headerActions} />;
}

function WithSuggestions({ userId, headerActions }: { userId: string; headerActions?: ReactNode }) {
  const [params] = useSearchParams();
  const ungrouped = filterFrom(params.get('filter')) === 'ungrouped';
  const suggestions = useDeckSuggestions(userId, ungrouped);

  const hint = !ungrouped
    ? undefined
    : suggestions.off
      ? offHint
    : !suggestions.online
      ? 'You’re offline, so AI suggestions are paused. You can still move notes to a deck yourself.'
      : suggestions.hasDecks
        ? 'Ungrouped notes don’t belong to a deck yet. Dashed decks are AI suggestions: click one to move the note there.'
        : undefined;

  const deckSuggestion = (note: ListedNote) => {
    const deck = suggestions.suggestionFor(note.id);
    return deck && <DeckSuggestion userId={userId} note={note} deck={deck} choices={suggestions.choices} />;
  };

  return (
    <AllNotes
      deckSuggestion={ungrouped ? deckSuggestion : undefined}
      suggestionHint={hint}
      headerActions={headerActions}
    />
  );
}

function DeckSuggestion({
  userId,
  note,
  deck,
  choices,
}: {
  userId: string;
  note: ListedNote;
  deck: DeckChoice;
  choices: DeckChoice[];
}) {
  const storage = useStorage();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);

  const run = async (write: () => Promise<boolean>, to: DeckChoice) => {
    setBusy(true);
    try {
      toast.show({
        title: (await write())
          ? `${note.title} moved to ${to.title}.`
          : `Memory Lab didn’t move ${note.title}, as it or ${to.title} changed in the meantime.`,
      });
    } catch {
      toast.show({ title: 'Memory Lab couldn’t move that note. Nothing was changed. Try again.' });
    } finally {
      setBusy(false);
    }
  };

  const accept = () => run(() => storage.write('acceptDeckSuggestion', userId, note.id, deck.id!), deck);

  const choose = (choice: DeckChoice) => {
    setPicking(false);
    void run(async () => (await storage.write('moveNotes', userId, [note.id], choice.id)).length > 0, choice);
  };

  return (
    <span className="deck-suggestion">
      <button
        type="button"
        className="deck-suggestion-accept"
        aria-label={`Move ${note.title} to ${deck.title}`}
        disabled={busy}
        onClick={() => void accept()}
      >
        <PlusIcon size={12} aria-hidden="true" />
        {deck.title}
      </button>
      <Popover
        open={picking}
        onOpenChange={setPicking}
        title="Move to deck"
        align="start"
        trigger={
          <button
            type="button"
            className="deck-suggestion-change"
            aria-label={`Choose another deck for ${note.title}`}
            disabled={busy}
          >
            <ChevronDownIcon size={14} />
          </button>
        }
      >
        <DeckChoices choices={choices} onChoose={choose} />
      </Popover>
    </span>
  );
}
