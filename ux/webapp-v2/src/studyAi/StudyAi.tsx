import { lazy, Suspense, useLayoutEffect, useRef, useState, type RefObject } from 'react';

import { Button } from '../components/Button';
import { CloseIcon, StudyAIIcon } from '../components/icons';
import type { Place } from '../frame/place';
import { useUnsavedText } from '../update/typedText';
import { Composer } from './Composer';
import type { EarlyQuestion } from './screenContext';
import type { ComposerState, StudyAiPanelProps } from './StudyAiPanel';
import { StudyAiBoundary } from './StudyAiBoundary';
import { useBoxFocus } from './useBoxFocus';
import { useMainSelection } from './useMainSelection';
import './panelFrame.css';

// A lazy component keeps a failed load, so one that failed is replaced to fetch again the next time Study AI opens.
let failed = false;
const loadPanel = () =>
  lazy(() =>
    import('./StudyAiPanel').then(
      (module) => ({ default: module.StudyAiPanel }),
      (error: unknown) => {
        // Study AI can have closed by now, so nothing on screen would hear of it.
        failed = true;
        throw error;
      },
    ),
  );
let Panel = loadPanel();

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
  initial,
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
  /** What the box opens with. */
  initial: string;
  /** Set to what says which text here would be lost by closing Study AI: the box's, after a question not yet asked. */
  unsent: RefObject<(() => string) | null>;
  /** Asks a question sent before the panel has loaded. */
  onAsk: (text: string) => void;
  onClose: () => void;
}) {
  const [LazyPanel] = useState(panelToOpen);
  const [composer, setComposer] = useState<ComposerState | null>(null);
  const [broken, setBroken] = useState(false);
  const actions: StudyAiPanelProps['actions'] = useRef(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const [controls, setControls] = useState<HTMLElement | null>(null);
  // Read before the box takes the focus, which clears it.
  const selection = useMainSelection(JSON.stringify(place));
  useBoxFocus(box, [thread, question]);
  // Offline the box takes no focus, and the button that opened Study AI is gone.
  useLayoutEffect(() => {
    if (document.activeElement === document.body) close.current?.focus();
  }, []);

  const loading = !composer && !broken;
  const waiting = loading ? question?.text : undefined;
  useUnsavedText(waiting !== undefined);

  useLayoutEffect(() => fill(box.current!, initial), []);
  useLayoutEffect(() => {
    unsent.current = () => {
      const agent = actions.current;
      const waitsForAgent = agent && !agent.ready ? agent.sentText : null;
      return joined(waiting ?? waitsForAgent, box.current?.value ?? '');
    };
  });

  // Closing Study AI to try again drops the question.
  useLayoutEffect(() => {
    if (broken && question) fill(box.current!, joined(question.text, box.current!.value));
  }, [broken, question]);

  return (
    <aside aria-label="Study AI" aria-busy={loading || undefined} className="study-ai">
      <div className="study-ai-header">
        <span className="study-ai-mark">
          <StudyAIIcon size={16} />
        </span>
        <h2 className="study-ai-title">Study AI</h2>
        <div ref={setControls} className="study-ai-controls" />
        <Button ref={close} variant="ghost" iconOnly aria-label="Close Study AI" onClick={onClose}>
          <CloseIcon size={16} />
        </Button>
      </div>
      <StudyAiBoundary onFail={() => setBroken(true)}>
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
            controls={controls}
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

const joined = (...texts: (string | null)[]) => texts.filter(Boolean).join('\n\n');

function fill(box: HTMLTextAreaElement, text: string) {
  if (!text) return;
  box.value = text;
  box.setSelectionRange(text.length, text.length);
  // The text counts as typed in this box, so a reload knows it would lose it.
  box.dispatchEvent(new Event('input', { bubbles: true }));
}
