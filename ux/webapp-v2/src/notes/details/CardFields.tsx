import { clozeAnswers } from '@memorylab/core';
import { useId, useRef, type Ref } from 'react';

import { Button } from '../../components/Button';
import { makeBlank, type CardKind, type Cloze, type Flashcard } from './fields';

type FieldsProps<Card> = { card: Card; onChange: (card: Card) => void; autoFocus?: boolean };

/** What a card of the kind given is written in. */
export function CardFields({ kind, card, ...rest }: { kind: CardKind } & FieldsProps<Flashcard | Cloze>) {
  return kind === 'flashcard' ? <FlashcardFields card={card as Flashcard} {...rest} /> : <ClozeFields card={card as Cloze} {...rest} />;
}

function FlashcardFields({ card: flashcard, onChange, autoFocus }: FieldsProps<Flashcard>) {
  return (
    <>
      <Field
        label="Front"
        value={flashcard.front}
        onChange={(front) => onChange({ ...flashcard, front })}
        autoFocus={autoFocus}
      />
      <Field label="Back" value={flashcard.back} onChange={(back) => onChange({ ...flashcard, back })} />
      <Field
        label="Hint (optional)"
        value={flashcard.hint}
        onChange={(hint) => onChange({ ...flashcard, hint })}
        rows={1}
      />
    </>
  );
}

function ClozeFields({ card: cloze, onChange, autoFocus }: FieldsProps<Cloze>) {
  const clozeText = useRef<HTMLTextAreaElement>(null);
  const blanks = clozeAnswers(cloze.text).length;
  return (
    <>
      <Field
        label="Title (optional)"
        value={cloze.title}
        onChange={(title) => onChange({ ...cloze, title })}
        rows={1}
      />
      <Field
        label="Cloze text"
        value={cloze.text}
        onChange={(text) => onChange({ ...cloze, text })}
        rows={4}
        textRef={clozeText}
        autoFocus={autoFocus}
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
            if (area) onChange({ ...cloze, text: makeBlank(cloze.text, area.selectionStart, area.selectionEnd) });
          }}
        >
          Make blank
        </Button>
      </div>
    </>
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
