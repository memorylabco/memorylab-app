import { clozeOf, flashcardOf } from '@memorylab/core';
import { useEffect, useId, useRef, useState } from 'react';

import { Button } from '../../components/Button';
import { CardsIcon, ChevronDownIcon, ChevronRightIcon } from '../../components/icons';
import { Formatted } from '../../revision/Formatted';
import { CardText } from './CardText';
import type { CardKind } from './fields';

const names: Record<CardKind, string> = { flashcard: 'Flashcard', cloze: 'Cloze' };

/** A card as the AI drafted it: one line, which opens to the card and what can be done with it. */
export function DraftedCardLine({
  note,
  kind,
  disabled,
  canRewrite,
  onEdit,
  onRemove,
  onRewrite,
}: {
  note: Record<string, unknown>;
  kind: CardKind;
  disabled: boolean;
  /** Whether the AI can be reached and the person allows it. */
  canRewrite: boolean;
  onEdit: () => void;
  onRemove: () => void;
  /** Puts another draft, of the kind given, in this one's place, and resolves to whether it did. It isn't offered without this. */
  onRewrite?: (as: CardKind, signal: AbortSignal) => Promise<boolean>;
}) {
  const body = useId();
  const [open, setOpen] = useState(false);
  const [rewriting, setRewriting] = useState<'asking' | 'failed' | null>(null);
  const asking = useRef<AbortController | null>(null);
  useEffect(() => () => asking.current?.abort(), []);

  const card = kind === 'flashcard' ? flashcardOf(note) : clozeOf(note);
  if (!card) return null;
  const hint = kind === 'flashcard' ? flashcardOf(note)?.hint : undefined;
  const other = kind === 'flashcard' ? 'cloze' : 'flashcard';
  const otherTaken = !!(other === 'cloze' ? clozeOf(note) : flashcardOf(note));
  const busy = disabled || rewriting === 'asking';

  const rewrite = async (as: CardKind) => {
    if (!onRewrite) return;
    const controller = (asking.current = new AbortController());
    setRewriting('asking');
    const written = await onRewrite(as, controller.signal).catch(() => false);
    if (!controller.signal.aborted) setRewriting(written ? null : 'failed');
  };

  return (
    <div className="note-draft">
      <button type="button" className="note-draft-line" aria-expanded={open} aria-controls={open ? body : undefined} onClick={() => setOpen(!open)}>
        <CardsIcon size={16} className="note-draft-icon" />
        <span className="note-draft-name">
          <strong>{names[kind]}</strong> drafted for revision
        </span>
        <span className="note-draft-see">
          {open ? 'Close' : 'See it'}
          {open ? <ChevronDownIcon size={14} className="note-draft-up" /> : <ChevronRightIcon />}
        </span>
      </button>
      {open && (
        <div id={body} className="note-card">
          <CardText kind={kind} card={card} />
          {hint?.trim() && (
            <div className="note-draft-hint">
              <span>Hint</span>
              <Formatted markdown={hint} className="note-draft-hint-text" />
            </div>
          )}
          <div className="note-draft-actions">
            <Button variant="ghost" size="sm" disabled={busy} onClick={onEdit}>
              Edit
            </Button>
            {onRewrite && (
              <Button variant="ghost" size="sm" disabled={busy || !canRewrite} onClick={() => void rewrite(kind)}>
                Rewrite
              </Button>
            )}
            {onRewrite && !otherTaken && (
              <Button variant="ghost" size="sm" disabled={busy || !canRewrite} onClick={() => void rewrite(other)}>
                Make it a {other}
              </Button>
            )}
            <Button variant="ghost" size="sm" className="note-draft-remove" disabled={busy} onClick={onRemove}>
              Remove
            </Button>
          </div>
          <span role="status" className="note-draft-status">
            {rewriting === 'asking' ? 'Rewriting…' : rewriting === 'failed' ? 'Memory Lab couldn’t rewrite it. Try again.' : ''}
          </span>
        </div>
      )}
    </div>
  );
}
