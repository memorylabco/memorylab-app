import { clozeOf, flashcardOf, rewriteFields, storedCard, untouchedDraft, type Card, type CardKind, type Cloze, type Flashcard } from '@memorylab/core';
import { Fragment, useState, type ReactNode } from 'react';
import { useOnline } from 'webapp-v2/src/frame/online';
import { CardForm } from 'webapp-v2/src/notes/details/CardForm';
import { CardText } from 'webapp-v2/src/notes/details/CardText';
import { DraftedCardLine } from 'webapp-v2/src/notes/details/DraftedCardLine';
import 'webapp-v2/src/notes/details/NoteDetails.css';
import { OwnCard } from 'webapp-v2/src/notes/details/OwnCard';
import { DeckPicker } from './DeckPicker';
import type { Deck, Draft } from './draft';
import { Quote } from './Quote';
import './saving.css';

const problems = {
  failed: 'Memory Lab couldn’t save that change. Try again.',
  changed: 'Its card was changed in another app, and is now as it is there. Make your change again if you still want it.',
  deleted: 'This note was deleted in another app.',
};

export type Outcome = 'saved' | keyof typeof problems;

const kinds = ['flashcard', 'cloze'] as const;

/** A note the AI wrote, with what the person can change on it. Nothing can be changed without `onChange`. */
export function SavedNote({
  note,
  label = 'Saved note',
  onChange,
  rewrite,
  decks,
}: {
  note: Draft;
  label?: string;
  /** Saves these fields of the note, and resolves to whether it did, or why not. */
  onChange?: (fields: Partial<Draft>) => Promise<Outcome>;
  /** Has the AI draft another exercise, which isn't offered without this. */
  rewrite?: (kind: CardKind, signal: AbortSignal) => Promise<Card | null>;
  /** Lists the decks it can move to, which isn't offered without this. */
  decks?: () => Promise<Deck[]>;
}) {
  const online = useOnline();
  // `opened` is the card as it was when the form opened.
  const [editing, setEditing] = useState<{ kind: CardKind; opened: string } | null>(null);
  const [changing, setChanging] = useState(false);
  const [problem, setProblem] = useState<keyof typeof problems | null>(null);
  const drafted = untouchedDraft(note);

  const change = async (fields: Partial<Draft>) => {
    setProblem(null);
    setChanging(true);
    const outcome = await onChange!(fields);
    setChanging(false);
    setProblem(outcome === 'saved' ? null : outcome);
    return outcome === 'saved';
  };

  const exercise = (kind: CardKind): ReactNode => {
    const card = kind === 'flashcard' ? flashcardOf(note) : clozeOf(note);
    if (editing?.kind === kind) {
      return (
        <Fragment key={kind}>
          {JSON.stringify(card) !== editing.opened && <ChangedSince kind={kind} card={card} />}
          <CardForm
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
        </Fragment>
      );
    }
    if (!card) return null;
    const edit = () => setEditing({ kind, opened: JSON.stringify(card) });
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
            if (!card) return false;
            setProblem(null);
            const outcome = await onChange!(rewriteFields(note, card));
            // The line itself says when it only failed.
            if (outcome === 'changed' || outcome === 'deleted') setProblem(outcome);
            return outcome === 'saved';
          })
        }
      />
    );
  };
  const exercises = kinds.map(exercise).filter(Boolean);

  return (
    <article className="saved-note" aria-label={label}>
      <h1 className="saved-title">{note.title}</h1>
      {note.page?.selection && <Quote text={note.page.selection} />}
      {note.explanation && <p className="saved-explanation">{note.explanation}</p>}
      {decks && <DeckPicker deck={note.deck} list={decks} disabled={changing} onChoose={(deck) => void change({ deck })} />}
      {exercises.length > 0 && <div className="saved-exercise">{exercises}</div>}
      {/* The form shows a change made elsewhere itself. */}
      {problem && !(problem === 'changed' && editing) && (
        <p className="saved-failed" role="alert">
          {problems[problem]}
        </p>
      )}
    </article>
  );
}

/** What the card being edited says now, before the edit replaces it. */
function ChangedSince({ kind, card }: { kind: CardKind; card: Flashcard | Cloze | undefined }) {
  const hint = card && 'hint' in card ? card.hint.trim() : '';
  return (
    <div className="saved-changed" role="alert">
      <p>
        {card
          ? 'This card has changed since you opened it. Saving yours replaces what it says now:'
          : 'This card has been removed since you opened it. Saving yours adds it again.'}
      </p>
      {card && <CardText kind={kind} card={card} />}
      {hint && <p>Hint: {hint}</p>}
    </div>
  );
}
