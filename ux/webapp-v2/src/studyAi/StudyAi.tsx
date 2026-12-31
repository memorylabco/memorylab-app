import { lazy, Suspense, useLayoutEffect, useRef, useState, type RefObject } from 'react';

import type { Place } from '../frame/place';
import { useUnsavedText } from '../update/typedText';
import { Composer } from './Composer';
import type { EarlyQuestion } from './screenContext';
import type { ComposerState, StudyAiPanelProps } from './StudyAiPanel';
import { StudyAiBoundary } from './StudyAiBoundary';
import { useBoxFocus } from './useBoxFocus';
import { useMainSelection } from './useMainSelection';
import './panelFrame.css';

const loadPanel = () => lazy(() => import('./StudyAiPanel').then((module) => ({ default: module.StudyAiPanel })));

// A lazy component keeps a failed load, so one that failed is replaced to fetch again the next time Study AI opens.
let Panel = loadPanel();
let failed = false;

function panelToOpen() {
  if (failed) {
    Panel = loadPanel();
    failed = false;
  }
  return Panel;
}

/**
 * Study AI beside the screen. Its box is there from the start and stays while the rest of the panel is fetched, so no
 * key or press is lost as the panel arrives.
 */
export function StudyAi({
  place,
  online,
  thread,
  question,
  unsent,
  onAsk,
  onClose,
}: {
  place: Place;
  online: boolean;
  /** A thread to open, a new object each time it should open. */
  thread: { id: string } | null;
  /** A question to ask, a new object each time it should be asked. */
  question: EarlyQuestion | null;
  /** What was typed in the box when Study AI last closed without having loaded, which it opens with. */
  unsent: RefObject<string>;
  /** Asks a question sent before the panel has loaded. */
  onAsk: (text: string) => void;
  onClose: () => void;
}) {
  const [LazyPanel] = useState(panelToOpen);
  const [composer, setComposer] = useState<ComposerState | null>(null);
  const [broken, setBroken] = useState(false);
  const actions: StudyAiPanelProps['actions'] = useRef(null);
  const box = useRef<HTMLTextAreaElement>(null);
  // Read before the box takes the focus, which clears it.
  const selection = useMainSelection(JSON.stringify(place));
  useBoxFocus(box, [thread, question]);

  const waiting = composer ? undefined : question?.text;
  useUnsavedText(waiting !== undefined);

  useLayoutEffect(() => {
    const field = box.current!;
    fill(field, unsent.current);
    unsent.current = '';
    return () => {
      if (!actions.current) unsent.current = field.value;
    };
  }, [unsent]);

  return (
    <aside aria-label="Study AI" aria-busy={!composer || undefined} className="study-ai">
      <StudyAiBoundary
        onFail={() => {
          failed = true;
          setBroken(true);
          // Closing Study AI to try again drops the question.
          if (question) fill(box.current!, [question.text, box.current!.value].filter(Boolean).join('\n\n'));
        }}
        onClose={onClose}
      >
        <Suspense fallback={<div className="study-ai-body">{waiting !== undefined && <div className="study-ai-user">{waiting}</div>}</div>}>
          <LazyPanel
            place={place}
            online={online}
            thread={thread}
            question={question}
            selection={selection}
            box={box}
            actions={actions}
            onComposer={setComposer}
            onClose={onClose}
          />
        </Suspense>
      </StudyAiBoundary>
      <Composer
        online={online}
        off={broken || composer?.off}
        busy={composer?.busy}
        placeholder={composer?.explaining ? 'Ask a follow-up' : undefined}
        onSend={(text) => {
          if (actions.current) return actions.current.send(text);
          // One question waits at a time.
          if (question) return false;
          onAsk(text);
          return true;
        }}
        onStop={() => actions.current?.stop()}
        boxRef={box}
      />
    </aside>
  );
}

function fill(box: HTMLTextAreaElement, text: string) {
  if (!text) return;
  box.value = text;
  box.setSelectionRange(text.length, text.length);
  // The text counts as typed in this box, so a reload knows it would lose it.
  box.dispatchEvent(new Event('input', { bubbles: true }));
}
