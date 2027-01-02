import { clozeOf, draftCard, flashcardOf, type ContentDocument } from '@memorylab/core';
import { useEffect, useId, useRef, useState } from 'react';

import { useAuth } from '../../auth/AuthProvider';
import { authorisedFetch } from '../../auth/authorisedFetch';
import { contentApiUrl } from '../../auth/config';
import { Button } from '../../components/Button';
import { CardsIcon, ChevronDownIcon, ChevronRightIcon } from '../../components/icons';
import { useOnline } from '../../frame/frameData';
import { Formatted } from '../../revision/Formatted';
import { useStorage } from '../../storage/StorageProvider';
import { CardText } from './CardText';
import type { CardKind } from './fields';

const names: Record<CardKind, string> = { flashcard: 'Flashcard', cloze: 'Cloze' };

/** A card as the AI drafted it: one line, which opens to the card and what can be done with it. */
export function DraftedCard({
  userId,
  note,
  kind,
  disabled,
  onEdit,
  onRemove,
  onChoose,
}: {
  userId: string;
  note: ContentDocument;
  kind: CardKind;
  disabled: boolean;
  onEdit: () => void;
  onRemove: () => void;
  /** Called as the person asks for another draft. */
  onChoose?: () => void;
}) {
  const { user } = useAuth();
  const storage = useStorage();
  const online = useOnline();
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
    if (!user) return;
    onChoose?.();
    const controller = (asking.current = new AbortController());
    setRewriting('asking');
    const text = { noteId: note.id, title: String(note.title ?? ''), content: String(note.content ?? '') };
    const written = await draftCard(authorisedFetch(contentApiUrl, user.idToken), text, as, controller.signal)
      .then((drafted) => !!drafted && storage.write('rewriteDraft', userId, note.id, drafted))
      .catch(() => false);
    if (!controller.signal.aborted) setRewriting(written ? null : 'failed');
  };

  return (
    <div className="note-draft" data-open={open || undefined}>
      <button type="button" className="note-draft-line" aria-expanded={open} aria-controls={open ? body : undefined} onClick={() => setOpen(!open)}>
        <CardsIcon size={18} className="note-draft-icon" />
        <span className="note-draft-name">
          <strong>{names[kind]}</strong> drafted for revision
        </span>
        <span className="note-draft-see">
          {open ? 'Close' : 'See it'}
          {open ? <ChevronDownIcon size={14} className="note-draft-up" /> : <ChevronRightIcon />}
        </span>
      </button>
      {open && (
        <div id={body} className="note-draft-body">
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
            <Button variant="ghost" size="sm" disabled={busy || !online} onClick={() => void rewrite(kind)}>
              Rewrite
            </Button>
            {!otherTaken && (
              <Button variant="ghost" size="sm" disabled={busy || !online} onClick={() => void rewrite(other)}>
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
