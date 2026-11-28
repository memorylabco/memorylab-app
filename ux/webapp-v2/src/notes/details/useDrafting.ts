import { useEffect, useRef, useState } from 'react';

import type { CardKind, Cloze, Flashcard } from './fields';
import type { DraftCard } from './suggestions';

export type Drafting = 'ready' | 'drafting' | 'drafted' | 'kept' | 'failed';

/**
 * Asks the AI for a card of one kind, handing each draft to `onDrafted` unless `keep` was called since it was asked
 * for. A draft on its way when the AI stops being allowed fills nothing.
 */
export function useDrafting(
  kind: CardKind,
  draft: DraftCard | undefined,
  onDrafted: (card: Flashcard | Cloze) => void,
  initial: Drafting = 'ready',
) {
  const [status, setStatus] = useState<Drafting>(initial);
  const pending = useRef<AbortController | null>(null);
  const latest = useRef({ draft, onDrafted });
  latest.current = { draft, onDrafted };

  useEffect(() => {
    if (draft || !pending.current) return;
    pending.current.abort();
    pending.current = null;
    setStatus('failed');
  }, [draft]);

  useEffect(() => () => pending.current?.abort(), []);

  const redraft = () => {
    const ask = latest.current.draft;
    if (!ask) return;
    pending.current?.abort();
    const controller = (pending.current = new AbortController());
    setStatus('drafting');
    const settle = (card: Flashcard | Cloze | null) => {
      if (controller.signal.aborted) return;
      pending.current = null;
      if (!card) return setStatus('failed');
      latest.current.onDrafted(card);
      setStatus('drafted');
    };
    ask(kind, controller.signal).then(settle, () => settle(null));
  };

  /** The user's edit wins over a draft still on its way. */
  const keep = () => {
    if (!pending.current) return;
    pending.current.abort();
    pending.current = null;
    setStatus('kept');
  };

  /** Stops waiting for a draft, as leaving the draft does. */
  const stop = () => {
    pending.current?.abort();
    pending.current = null;
  };

  return { status, redraft, keep, stop, available: draft !== undefined };
}
