import { useLayoutEffect, useRef, type RefObject } from 'react';

import type { Place } from '../frame/place';
import { useUnsavedText } from '../update/typedText';
import { Composer } from './Composer';
import { useMainSelection, type MainSelection } from './useMainSelection';
import './panelFrame.css';

/** Puts the cursor in a box as it opens, unless the user is typing somewhere by then. */
export function focusUnlessTyping(box: HTMLElement | null) {
  const active = document.activeElement;
  if (active && active !== document.body && active.matches('input, textarea, [contenteditable="true"]')) return;
  box?.focus();
}

/** What was typed in Study AI's box, and selected beside it, before its panel loaded, which the panel takes over. */
export type Early = { text: string; selection: MainSelection | null };

export function takeEarlyText(early: RefObject<Early>, box: HTMLTextAreaElement) {
  const { text } = early.current;
  if (!text) return;
  early.current.text = '';
  box.value = text;
  box.setSelectionRange(text.length, text.length);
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
    focusUnlessTyping(box);
    return () => {
      early.current.text = box.value;
    };
  }, [early]);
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
