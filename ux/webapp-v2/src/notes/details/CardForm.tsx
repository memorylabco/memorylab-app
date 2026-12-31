import { clozeAnswers } from '@memorylab/core';
import { useId, useRef, useState, type Ref } from 'react';

import { Button } from '../../components/Button';
import {
  canSaveCloze,
  canSaveFlashcard,
  makeBlank,
  type CardKind,
  type Cloze,
  type Flashcard,
} from './fields';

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
  const opened = left ?? card;
  const [flashcard, setFlashcard] = useState<Flashcard>(
    kind === 'flashcard' && opened ? (opened as Flashcard) : { front: '', back: '', hint: '' },
  );
  const [cloze, setCloze] = useState<Cloze>(kind === 'cloze' && opened ? (opened as Cloze) : { title: '', text: '' });
  const editFlashcard = (next: Flashcard) => {
    setFlashcard(next);
    onEdit(next);
  };
  const editCloze = (next: Cloze) => {
    setCloze(next);
    onEdit(next);
  };
  const clozeText = useRef<HTMLTextAreaElement>(null);
  const ready = kind === 'flashcard' ? canSaveFlashcard(flashcard) : canSaveCloze(cloze);
  const blanks = clozeAnswers(cloze.text).length;

  return (
    <form
      className="note-card-form"
      data-kept-text
      aria-label={`${card ? 'Edit' : 'New'} ${names[kind].toLowerCase()}`}
      onSubmit={(event) => {
        event.preventDefault();
        if (ready && !saving) onSave(kind === 'flashcard' ? flashcard : cloze);
      }}
    >
      <fieldset className="note-card-fieldset" disabled={saving}>
        <span className="note-card-kind">{names[kind]}</span>
        {kind === 'flashcard' ? (
          <>
            <Field
              label="Front"
              value={flashcard.front}
              onChange={(front) => editFlashcard({ ...flashcard, front })}
              autoFocus={!left}
            />
            <Field label="Back" value={flashcard.back} onChange={(back) => editFlashcard({ ...flashcard, back })} />
            <Field
              label="Hint (optional)"
              value={flashcard.hint}
              onChange={(hint) => editFlashcard({ ...flashcard, hint })}
              rows={1}
            />
          </>
        ) : (
          <>
            <Field
              label="Title (optional)"
              value={cloze.title}
              onChange={(title) => editCloze({ ...cloze, title })}
              rows={1}
            />
            <Field
              label="Cloze text"
              value={cloze.text}
              onChange={(text) => editCloze({ ...cloze, text })}
              rows={4}
              textRef={clozeText}
              autoFocus={!left}
            />
            <div className="note-card-blanks">
              <span className="note-card-help">
                Select words and choose Make blank, or type {'{{ }}'} around them. {blanks}{' '}
                {blanks === 1 ? 'blank' : 'blanks'} so far.
              </span>
              <Button
                size="sm"
                onClick={() => {
                  const area = clozeText.current;
                  if (area) editCloze({ ...cloze, text: makeBlank(cloze.text, area.selectionStart, area.selectionEnd) });
                }}
              >
                Make blank
              </Button>
            </div>
          </>
        )}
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

function Field({
  label,
  value,
  onChange,
  rows = 2,
  textRef,
  autoFocus,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  textRef?: Ref<HTMLTextAreaElement>;
  autoFocus?: boolean;
}) {
  const id = useId();
  return (
    <div className="note-card-field">
      <label htmlFor={id} className="note-card-label">
        {label}
      </label>
      <textarea
        id={id}
        ref={textRef}
        className="note-card-input"
        rows={rows}
        value={value}
        autoFocus={autoFocus}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
