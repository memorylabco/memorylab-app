import { useState } from 'react';

import { Button } from '../../components/Button';
import { CardFields } from './CardFields';
import { canSaveCard, emptyCard, type CardKind, type Cloze, type Flashcard } from './fields';

type Props = {
  kind: CardKind;
  /** The card on the note, when this edits it rather than adds one. */
  card?: Flashcard | Cloze;
  /** What the form held when it was left, which it opens with, leaving the cursor where it is. */
  left?: Flashcard | Cloze;
  saving: boolean;
  onEdit: (card: Flashcard | Cloze) => void;
  onSave: (card: Flashcard | Cloze) => void;
  onCancel: () => void;
  onRemove?: () => void;
};

const names: Record<CardKind, string> = { flashcard: 'Flashcard', cloze: 'Cloze' };

export function CardForm({ kind, card, left, saving, onEdit, onSave, onCancel, onRemove }: Props) {
  const [written, setWritten] = useState(left ?? card ?? emptyCard(kind));
  const ready = canSaveCard(kind, written);

  return (
    <form
      className="note-card-form"
      data-kept-text
      aria-label={`${card ? 'Edit' : 'New'} ${names[kind].toLowerCase()}`}
      onSubmit={(event) => {
        event.preventDefault();
        if (ready && !saving) onSave(written);
      }}
    >
      <fieldset className="note-card-fieldset" disabled={saving}>
        <span className="note-card-kind">{names[kind]}</span>
        <CardFields
          kind={kind}
          card={written}
          autoFocus={!left}
          onChange={(next) => {
            setWritten(next);
            onEdit(next);
          }}
        />
        <div className="note-card-actions">
          <Button type="submit" variant="primary" size="sm" disabled={!ready}>
            {card ? 'Save card' : 'Add card'}
          </Button>
          <Button size="sm" onClick={onCancel}>
            Cancel
          </Button>
          {onRemove && (
            <Button variant="ghost" size="sm" className="note-card-remove" onClick={onRemove}>
              Remove card
            </Button>
          )}
        </div>
      </fieldset>
    </form>
  );
}
