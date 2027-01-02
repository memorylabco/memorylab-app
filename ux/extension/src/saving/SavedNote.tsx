import { clozeOf, draftFields, flashcardOf, storedCard, untouchedDraft, type Card, type CardKind } from '@memorylab/core';
import { useState, type ReactNode } from 'react';
import { useOnline } from 'webapp-v2/src/frame/online';
import { CardForm } from 'webapp-v2/src/notes/details/CardForm';
import { DraftedCardLine } from 'webapp-v2/src/notes/details/DraftedCardLine';
import 'webapp-v2/src/notes/details/NoteDetails.css';
import { OwnCard } from 'webapp-v2/src/notes/details/OwnCard';
import { DeckPicker } from './DeckPicker';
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
