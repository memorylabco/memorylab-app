import { usePreventRemove } from 'expo-router';
import { useState, type ReactNode } from 'react';

import { ConfirmDialog } from '@/components/ConfirmDialog';
import { TrashIcon } from '@/components/icons';
import { useColors } from '@/theme';
import { useKeepWriting } from './useKeptWriting';

const questions = {
  note: { title: 'Discard this note?', message: 'It hasn’t been saved, so what you’ve written will be lost.' },
  changes: { title: 'Discard your changes?', message: 'They haven’t been saved, so what you’ve changed will be lost.' },
};

export type UnsavedWriting = {
  /** Closes by calling `leave`, once the person agrees to discard any writing. */
  close(leave: () => void): void;
  /** Closes by calling `leave`, keeping `writing` on the phone for when the form is next opened. */
  closeKeeping(writing: object | null, leave: () => void): void;
  /** Forgets the writing, then closes by calling `leave`. */
  discard(leave: () => void): void;
  /** The writing is being saved, so the screen can close without asking. */
  finish(): void;
  /** Saving failed, so the writing is kept and asked about again. */
  resume(): void;
  /** The question, while it is asked. */
  question: ReactNode;
};

/**
 * Keeps a form's writing on the phone as it is written, null while it holds none, and asks before the form or its
 * screen closes over it. What was left in its place that the form doesn't show, its `beside`, is kept without the
 * form's writing, and stays once that is discarded.
 */
export function useUnsavedWriting(
  place: string,
  writing: object | null,
  {
    discards,
    inModal,
    onAsk,
    beside = null,
  }: { discards: keyof typeof questions; inModal?: boolean; onAsk?: () => void; beside?: object | null },
): UnsavedWriting {
  const colors = useColors();
  const kept = useKeepWriting(place, writing ?? beside);
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  const [closing, setClosing] = useState(false);

  const ask = (leave: () => void) => {
    onAsk?.();
    setLeaving(() => leave);
  };
  const discard = (leave: () => void) => {
    kept.leave(beside);
    setClosing(true);
    leave();
  };

  usePreventRemove(writing !== null && !closing, ({ repeat }) => {
    if (!kept.finished()) return ask(repeat);
    setClosing(true);
    repeat();
  });

  return {
    close: (leave) => {
      // With no Modal of its own, the question gets Android's back through the form.
      if (leaving) setLeaving(null);
      else if (writing === null || kept.finished()) leave();
      else ask(leave);
    },
    closeKeeping: (writing, leave) => {
      kept.keepLast(writing ?? beside);
      leave();
    },
    discard,
    finish: kept.finish,
    resume: kept.resume,
    question: leaving && (
      <ConfirmDialog
        icon={<TrashIcon color={colors.danger} size={24} />}
        title={questions[discards].title}
        message={questions[discards].message}
        confirm="Discard"
        cancel="Keep editing"
        inModal={inModal}
        onConfirm={() => discard(leaving)}
        onCancel={() => setLeaving(null)}
      />
    ),
  };
}
