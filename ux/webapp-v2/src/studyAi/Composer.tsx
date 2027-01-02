import { useId, type KeyboardEvent, type ReactNode, type RefObject } from 'react';

import { useAi } from '../ai/useAi';
import { Button } from '../components/Button';
import './panelFrame.css';

function SendIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 19V5M6 11l6-6 6 6" />
    </svg>
  );
}

function StopIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <rect x="5" y="5" width="14" height="14" rx="2" />
    </svg>
  );
}

export function Composer({
  online,
  off = false,
  busy = false,
  placeholder = 'Ask about your notes, or ask for a quiz',
  onSend,
  onStop,
  boxRef,
}: {
  online: boolean;
  /** Nothing can be asked, though there is a connection. The box still takes what is typed, which would go elsewhere. */
  off?: boolean;
  busy?: boolean;
  placeholder?: string;
  /** Says whether the question was taken, which empties the box. */
  onSend: (text: string) => boolean;
  onStop?: () => void;
  boxRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const aiOff = useAi() === 'off';
  const field = useId();
  const disabled = !online || off;
  const submit = () => {
    const box = boxRef.current;
    if (!box || disabled || busy || !box.value.trim()) return;
    if (onSend(box.value)) box.value = '';
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };
  let footer: ReactNode = 'Uses your notes and general knowledge, so check what matters.';
  if (busy) footer = 'Stop keeps what’s written so far.';
  return (
    <div className="study-ai-composer">
      <div className="study-ai-field" data-off={!online || undefined}>
        <label htmlFor={field} className="ml-visually-hidden">
          Ask Study AI
        </label>
        {/* It keeps its own text: a render as Study AI loads, given the text before a key, would wipe that key in Safari. */}
        <textarea
          ref={boxRef}
          id={field}
          rows={2}
          disabled={!online}
          placeholder={aiOff ? 'AI is off' : !online ? 'Study AI is offline' : placeholder}
          onKeyDown={onKeyDown}
        />
        {busy ? (
          <Button variant="primary" iconOnly aria-label="Stop" onClick={onStop}>
            <StopIcon />
          </Button>
        ) : (
          <Button variant="accent" iconOnly aria-label="Send" disabled={disabled} onClick={submit}>
            <SendIcon />
          </Button>
        )}
      </div>
      {online && <span className="study-ai-hint">{footer}</span>}
    </div>
  );
}
