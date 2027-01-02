import { clozeOf, draftFields, flashcardOf, storedCard, untouchedDraft, type Card, type CardKind } from '@memorylab/core';
import { useState, type ReactNode } from 'react';
import { Button } from 'webapp-v2/src/components/Button';
import { ChevronDownIcon } from 'webapp-v2/src/components/icons';
import { Popover } from 'webapp-v2/src/components/Popover';
import { useOnline } from 'webapp-v2/src/frame/online';
import { CardForm } from 'webapp-v2/src/notes/details/CardForm';
import { DeckChoices, ungrouped } from 'webapp-v2/src/notes/details/choices';
import { DraftedCardLine } from 'webapp-v2/src/notes/details/DraftedCardLine';
import 'webapp-v2/src/notes/details/NoteDetails.css';
import { OwnCard } from 'webapp-v2/src/notes/details/OwnCard';
import type { Deck, Draft } from './draft';
import { Quote } from './Quote';
import './saving.css';

const kinds = ['flashcard', 'cloze'] as const;

/** A note the AI wrote, with what the person can change on it. Nothing can be changed without `onChange`. */
export function SavedNote({
  note,
  onChange,
  rewrite,
  decks,
}: {
  note: Draft;
  /** Saves these fields of the note, and resolves to whether it did. */
  onChange?: (fields: Partial<Draft>) => Promise<boolean>;
  /** Has the AI draft another exercise, which isn't offered without this. */
  rewrite?: (kind: CardKind, signal: AbortSignal) => Promise<Card | null>;
  /** Lists the decks it can move to, which isn't offered without this. */
  decks?: () => Promise<Deck[]>;
}) {
  const online = useOnline();
  const [editing, setEditing] = useState<CardKind | null>(null);
  const [changing, setChanging] = useState(false);
  const [failed, setFailed] = useState(false);
  const drafted = untouchedDraft(note);

  const change = async (fields: Partial<Draft>) => {
    setFailed(false);
    setChanging(true);
    const changed = await onChange!(fields);
    setChanging(false);
    setFailed(!changed);
    return changed;
  };

  const exercise = (kind: CardKind): ReactNode => {
    const card = kind === 'flashcard' ? flashcardOf(note) : clozeOf(note);
    if (!card) return null;
    if (editing === kind) {
      return (
        <CardForm
          key={kind}
          kind={kind}
          card={card}
          saving={changing}
          onEdit={() => {}}
          onCancel={() => setEditing(null)}
          onSave={async (edited) => {
            if (await change(storedCard({}, kind, edited))) setEditing(null);
          }}
          onRemove={async () => {
            if (await change({ [kind]: undefined })) setEditing(null);
          }}
        />
      );
    }
    const edit = () => setEditing(kind);
    if (drafted !== kind) return <OwnCard key={kind} kind={kind} card={card} disabled={!onChange || changing} onEdit={edit} />;
    return (
      <DraftedCardLine
        key="drafted"
        note={note}
        kind={kind}
        disabled={!onChange || changing}
        canRewrite={online}
        onEdit={edit}
        onRemove={() => void change({ [kind]: undefined })}
        onRewrite={
          rewrite &&
          (async (as, signal) => {
            const card = await rewrite(as, signal);
            return !!card && onChange!(draftFields(note, card));
          })
        }
      />
    );
  };
  const exercises = kinds.map(exercise).filter(Boolean);

  return (
    <article className="saved-note" aria-label="Saved note">
      <h1 className="saved-title">{note.title}</h1>
      {note.page?.selection && <Quote text={note.page.selection} />}
      {note.explanation && <p className="saved-explanation">{note.explanation}</p>}
      {decks && <DeckPicker deck={note.deck} list={decks} disabled={changing} onChoose={(deck) => void change({ deck })} />}
      {exercises.length > 0 && <div className="saved-exercise">{exercises}</div>}
      {failed && (
        <p className="saved-failed" role="alert">
          Memory Lab couldn’t save that change. Try again.
        </p>
      )}
    </article>
  );
}

function DeckPicker({ deck, list, disabled, onChoose }: { deck: Deck | null; list: () => Promise<Deck[]>; disabled: boolean; onChoose: (deck: Deck | null) => void }) {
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
