import { useEffect, useState } from 'react';

import { Button } from '../../components/Button';
import { clozeParts } from '../../revision/revision';
import { canSaveCloze, canSaveFlashcard, type CardKind, type Cloze, type Flashcard } from './fields';
import type { DraftCard as Draft } from './suggestions';
import { useDrafting } from './useDrafting';

const names: Record<CardKind, string> = { flashcard: 'Flashcard', cloze: 'Cloze' };

type Props = {
  kind: CardKind;
  draft: Draft | undefined;
  saving: boolean;
  onAdd: (card: Flashcard | Cloze) => void;
  /** Opens the card in the form, with the draft if one came. */
  onEdit: (card: Flashcard | Cloze | undefined) => void;
  onDiscard: () => void;
};

/** A card the AI drafts from the note as soon as it is shown, saved only once added. */
export function DraftCard({ kind, draft, saving, onAdd, onEdit, onDiscard }: Props) {
  const [card, setCard] = useState<Flashcard | Cloze>();
  const { status, redraft, stop, available } = useDrafting(kind, draft, setCard);
  useEffect(redraft, []);

  const ready = card && status !== 'drafting' && (kind === 'flashcard' ? canSaveFlashcard(card as Flashcard) : canSaveCloze(card as Cloze));
  const failed = card
    ? `Couldn’t draft this card, so it’s unchanged.${available ? ' Click Redraft to try again.' : ''}`
    : `Couldn’t draft this card. Write it yourself${available ? ', or click Redraft' : ''}.`;
  const message = status === 'drafting' ? 'Drafting from your note…' : status === 'failed' ? failed : '';

  return (
    <div className="note-card note-card-draft" role="group" aria-label={`AI draft ${names[kind].toLowerCase()}`}>
      <div className="note-card-heading">
        <span className="note-card-kind">{names[kind]}</span>
        <span className="note-card-ai">AI draft</span>
      </div>
      <span className="note-card-help" aria-live="polite">
        {message}
      </span>
      {card && <CardText kind={kind} card={card} />}
      <div className="note-card-actions">
        <Button variant="primary" size="sm" disabled={!ready || saving} onClick={() => card && onAdd(card)}>
          Add card
        </Button>
        <Button
          size="sm"
          disabled={saving}
          onClick={() => {
            stop();
            onEdit(card);
          }}
        >
          Edit
        </Button>
        {available && (
          <Button size="sm" disabled={status === 'drafting' || saving} onClick={redraft}>
            Redraft
          </Button>
        )}
        <Button variant="ghost" size="sm" disabled={saving} onClick={onDiscard}>
          Discard
        </Button>
      </div>
    </div>
  );
}

export function CardText({ kind, card }: { kind: CardKind; card: Flashcard | Cloze }) {
  if (kind === 'flashcard') {
    const { front, back } = card as Flashcard;
    return (
      <>
        <span className="note-card-front">{front}</span>
        <span className="note-card-back">{back}</span>
      </>
    );
  }
  const { title, text } = card as Cloze;
  return (
    <>
      {title && <span className="note-card-front">{title}</span>}
      <span className="note-card-cloze">
        {clozeParts(text).map((part, at) =>
          'answer' in part ? (
            <mark key={at} className="note-card-blank">
              {part.answer}
            </mark>
          ) : (
            <span key={at}>{part.text}</span>
          ),
        )}
      </span>
    </>
  );
}
