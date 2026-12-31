import { useLayoutEffect, useRef, type RefObject } from 'react';

import type { Place } from '../frame/place';
import { useUnsavedText } from '../update/typedText';
import { Composer } from './Composer';
import { useMainSelection, type MainSelection } from './useMainSelection';
import './panelFrame.css';

/**
 * Puts the cursor in the box as it opens and whenever `opened` changes, before the browser hands over the next key,
 * unless the user is typing somewhere by then.
 */
export function useBoxFocus(box: RefObject<HTMLElement | null>, opened: unknown[]) {
  useLayoutEffect(() => {
    const focus = () => {
      const active = document.activeElement;
      if (active && active !== document.body && active.matches('input, textarea, [contenteditable="true"]')) return;
      box.current?.focus();
    };
    focus();
    // A dialog it was opened from gives the focus back as it closes.
    const later = setTimeout(focus);
    return () => clearTimeout(later);
  }, opened);
}

/** What was typed in Study AI's box, and selected beside it, before its panel loaded, which the panel takes over. */
export type Early = { text: string; caret: Caret; selection: MainSelection | null };

/** Where the cursor is in the text, or the words selected in it; at its end when null. */
type Caret = Pick<HTMLTextAreaElement, 'selectionStart' | 'selectionEnd' | 'selectionDirection'> | null;

export const nothingEarly = (): Early => ({ text: '', caret: null, selection: null });

/** Puts back in the box a question that couldn't be asked, before what was typed since. */
export function putBack(early: Early, question: string | undefined) {
  if (!question) return;
  early.text = [question, early.text].filter(Boolean).join('\n\n');
  early.caret = null;
}

export function takeEarlyText(early: RefObject<Early>, box: HTMLTextAreaElement) {
  const { text, caret } = early.current;
  if (!text) return;
  early.current.text = '';
  box.value = text;
  box.setSelectionRange(caret?.selectionStart ?? text.length, caret?.selectionEnd ?? text.length, caret?.selectionDirection);
  // The text counts as typed in this box, so a reload knows it would lose it.
  box.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Study AI's box while the rest of its panel is fetched, and the question sent from it or from the search. */
export function StudyAiLoading({
  place,
  online,
  early,
  question,
  onAsk,
}: {
  place: Place;
  online: boolean;
  early: RefObject<Early>;
  question: string | undefined;
  onAsk: (text: string) => void;
}) {
  const boxRef = useRef<HTMLTextAreaElement>(null);
  useUnsavedText(question !== undefined);
  const selection = useMainSelection(JSON.stringify(place));
  useLayoutEffect(() => {
    early.current.selection = selection;
  }, [early, selection]);
  useLayoutEffect(() => {
    const box = boxRef.current!;
    takeEarlyText(early, box);
    return () => {
      const { value, selectionStart, selectionEnd, selectionDirection } = box;
      early.current.text = value;
      early.current.caret = { selectionStart, selectionEnd, selectionDirection };
    };
  }, [early]);
  useBoxFocus(boxRef, []);
  return (
    <aside aria-label="Study AI" aria-busy="true" className="study-ai">
      <div className="study-ai-body">{question !== undefined && <div className="study-ai-user">{question}</div>}</div>
      <Composer
        online={online}
        boxRef={boxRef}
        onSend={(text) => {
          // One question waits at a time.
          if (question !== undefined) return false;
          onAsk(text);
          return true;
        }}
      />
    </aside>
  );
}
