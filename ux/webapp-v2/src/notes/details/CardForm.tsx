import { useId, useRef, useState, type Ref } from 'react';

import { Button } from '../../components/Button';
import {
  canSaveCloze,
  canSaveFlashcard,
  clozeAnswers,
  makeBlank,
  type CardKind,
  type Cloze,
  type Flashcard,
} from './fields';
import type { DraftCard } from './suggestions';
import { useDrafting, type Drafting } from './useDrafting';

type Props = {
  kind: CardKind;
  /** The card on the note, when this edits it rather than adds one. */
  card?: Flashcard | Cloze;
  /** What the form opens with when it adds a card, such as the AI's draft. */
  start?: Flashcard | Cloze;
  /** Given while the AI may redraft the card from the note. */
  draft?: DraftCard;
  /** Whether `start` is the AI's draft. */
  drafted?: boolean;
  saving: boolean;
  onSave: (card: Flashcard | Cloze) => void;
  onCancel: () => void;
  onRemove?: () => void;
};

const names: Record<CardKind, string> = { flashcard: 'Flashcard', cloze: 'Cloze' };

const adding: Record<Drafting, string> = {
  ready: 'Click Redraft for a draft from your note.',
  drafting: 'Drafting from your note…',
  drafted: 'Drafted from your note. Edit anything, then add it.',
  kept: 'Kept your edits. Click Redraft for a new draft.',
  failed: 'Couldn’t draft this card. Write it yourself, or click Redraft.',
};

const replacing: Record<Drafting, string> = {
  ...adding,
  ready: 'Click Redraft to replace this card with a draft from your note.',
  drafted: 'Drafted from your note. Cancel keeps the card as it was.',
  failed: 'Couldn’t draft this card, so it’s unchanged. Click Redraft to try again.',
};

export function CardForm({ kind, card, start, draft, drafted, saving, onSave, onCancel, onRemove }: Props) {
  const opened = card ?? start;
  const [flashcard, setFlashcard] = useState<Flashcard>(
    kind === 'flashcard' && opened ? (opened as Flashcard) : { front: '', back: '', hint: '' },
  );
  const [cloze, setCloze] = useState<Cloze>(kind === 'cloze' && opened ? (opened as Cloze) : { title: '', text: '' });
  const drafting = useDrafting(
    kind,
    draft,
    (next) => (kind === 'flashcard' ? setFlashcard(next as Flashcard) : setCloze(next as Cloze)),
    drafted ? 'drafted' : 'ready',
  );
  const editFlashcard = (next: Flashcard) => {
    drafting.keep();
    setFlashcard(next);
  };
  const editCloze = (next: Cloze) => {
    drafting.keep();
    setCloze(next);
  };
  const aiMessage = (card ? replacing : adding)[drafting.status];
  const clozeText = useRef<HTMLTextAreaElement>(null);
  const ready = kind === 'flashcard' ? canSaveFlashcard(flashcard) : canSaveCloze(cloze);
  const blanks = clozeAnswers(cloze.text).length;

  return (
    <form
      className="note-card-form"
      aria-label={`${card ? 'Edit' : 'New'} ${names[kind].toLowerCase()}`}
      onSubmit={(event) => {
        event.preventDefault();
        if (ready && !saving) onSave(kind === 'flashcard' ? flashcard : cloze);
      }}
    >
      <fieldset className="note-card-fieldset" disabled={saving}>
        <span className="note-card-kind">{names[kind]}</span>
        {(drafting.available || drafting.status !== 'ready') && (
          <div className="note-card-ai-strip">
            <span className="note-card-ai">AI</span>
            <span className="note-card-help" aria-live="polite">
              {drafting.available || drafting.status !== 'failed' ? aiMessage : 'Couldn’t draft this card. Write it yourself.'}
            </span>
            {drafting.available && (
              <Button size="sm" disabled={drafting.status === 'drafting'} onClick={drafting.redraft}>
                Redraft
              </Button>
            )}
          </div>
        )}
        {kind === 'flashcard' ? (
          <>
            <Field
              label="Front"
              value={flashcard.front}
              onChange={(front) => editFlashcard({ ...flashcard, front })}
              autoFocus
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
              autoFocus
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
