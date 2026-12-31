import { aiClient } from '@memorylab/agent/ai';
import { useEditorState, type Editor } from '@tiptap/react';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';

import { useAuth } from '../auth/AuthProvider';
import { authorisedFetch } from '../auth/authorisedFetch';
import { contentApiUrl } from '../auth/config';
import { Button } from '../components/Button';
import { useToast } from '../components/Toast';
import { focusNow } from '../editor/focusNow';
import { useOnline } from '../frame/frameData';
import { shortcutKeyLabel, withShortcutKey } from '../frame/shortcuts';
import { askWritingAssistant, MAKE_A_LIST, quickActions } from './askAi';
import {
  applyAnswer,
  askedRange,
  followRange,
  leftOut,
  listItems,
  stopFollowing,
  type Asked,
  type LeftOut,
  type Placement,
  type Range,
} from './askSelection';
import './WritingAssist.css';

const GAP = 8;
const MARGIN = 16;

type Request = { label: string | null; text: string };

/** An answer kept after Discard, for the toast's Show again. */
type Kept = { request: Request; answer: string };

type Opened = { key: number; asked: Asked; kept?: Kept };

type Reply = { status: 'idle' } | { status: 'asking' } | { status: 'answered'; text: string } | { status: 'failed' };

export type WritingAssistProps = {
  editor: Editor;
  /** The note or page as text, which the AI reads around the selection. */
  context: () => string;
  readOnly?: boolean;
};

/** The prompt ⌘J opens on text selected in `editor`, which needs the editor to have `AskSelection`. */
export function WritingAssist({ editor, context, readOnly = false }: WritingAssistProps) {
  const [opened, setOpened] = useState<Opened | null>(null);
  const opens = useRef(0);
  // A discarded answer's toast, whose Show again would open it on a newer selection's range.
  const discarded = useRef<(() => void) | null>(null);

  useEffect(() => {
    const storage = editor.storage.askSelection;
    storage.onAsk = (asked) => {
      discarded.current?.();
      discarded.current = null;
      followRange(editor, asked, true);
      setOpened({ key: ++opens.current, asked });
    };
    return () => {
      storage.onAsk = null;
    };
  }, [editor]);

  if (!opened) return null;

  const close = () => setOpened(null);
  const discard = (kept: Kept | undefined, closeToast: () => void) => {
    const range = askedRange(editor.state);
    if (kept && range) followRange(editor, range, false);
    else stopFollowing(editor);
    close();
    if (range) focusNow(editor).setTextSelection(range).run();
    discarded.current = closeToast;
    const session = opens.current;
    return kept && range ? () => showAgain(session, opened.asked.text, kept) : undefined;
  };
  const showAgain = (session: number, text: string, kept: Kept) => {
    const range = editor.isDestroyed || session !== opens.current ? null : askedRange(editor.state);
    if (!range) return;
    discarded.current = null;
    followRange(editor, range, true);
    setOpened({ key: ++opens.current, asked: { ...range, text }, kept });
  };

  return (
    <Prompt key={opened.key} editor={editor} opened={opened} context={context} readOnly={readOnly} onApplied={close} onDiscard={discard} />
  );
}

const sameRange = (a: (Range & { text: string }) | null, b: (Range & { text: string }) | null) =>
  a?.from === b?.from && a?.to === b?.to && a?.text === b?.text;

function Prompt({
  editor,
  opened,
  context,
  readOnly,
  onApplied,
  onDiscard,
}: {
  editor: Editor;
  opened: Opened;
  context: () => string;
  readOnly: boolean;
  onApplied: () => void;
  onDiscard: (kept: Kept | undefined, closeToast: () => void) => (() => void) | undefined;
}) {
  const { user } = useAuth();
  const online = useOnline();
  const toast = useToast();
  const key = shortcutKeyLabel();
  const [typed, setTyped] = useState('');
  const [request, setRequest] = useState<Request | null>(opened.kept?.request ?? null);
  const [reply, setReply] = useState<Reply>(opened.kept ? { status: 'answered', text: opened.kept.answer } : { status: 'idle' });
  const inFlight = useRef<AbortController | null>(null);
  const popup = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);

  const current = useEditorState({
    editor,
    selector: ({ editor: { state } }) => {
      const range = askedRange(state);
      return range && { from: range.from, to: range.to, text: state.doc.textBetween(range.from, range.to, '\n') };
    },
    equalityFn: sameRange,
  });
  const intact = current?.text === opened.asked.text;

  useEffect(() => {
    if (field.current && !field.current.disabled) field.current.focus();
    else popup.current?.focus();
    return () => inFlight.current?.abort();
  }, []);

  // Going offline ends the request without an error.
  useEffect(() => {
    if (online || !inFlight.current) return;
    inFlight.current.abort();
    inFlight.current = null;
    setReply({ status: 'idle' });
  }, [online]);

  function ask(next: Request) {
    if (!online || !user || !next.text.trim()) return;
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    setRequest(next);
    setReply({ status: 'asking' });
    const ai = aiClient(authorisedFetch(contentApiUrl, user.idToken));
    const settle = (next: Reply) => {
      if (controller.signal.aborted || inFlight.current !== controller) return;
      inFlight.current = null;
      setReply(next);
    };
    askWritingAssistant(ai, { context: context(), selected: opened.asked.text, request: next.text }, controller.signal).then(
      (text) => settle(text ? { status: 'answered', text } : { status: 'failed' }),
      () => settle({ status: 'failed' }),
    );
  }

  const answer = reply.status === 'answered' ? reply.text : null;
  const asList = request?.label === MAKE_A_LIST;
  const canApply = answer !== null && intact && current !== null && !readOnly;
  const leaves = answer !== null && current ? leavesOut(leftOut(editor.state, current, answer, asList ? 'list' : 'text')) : null;

  function apply(placement: Placement) {
    if (!canApply || !editor.isEditable) return;
    const { undo, forget } = applyAnswer(editor, current, answer, placement, asList ? 'list' : 'text');
    onApplied();
    toast.show({
      title: placement === 'replace' ? 'Replaced with the AI version' : 'Added the AI version below',
      action: { label: 'Undo', onClick: undo },
      onClose: forget,
    });
  }

  function discard() {
    inFlight.current?.abort();
    let shown: string | undefined;
    const again = onDiscard(answer !== null && request ? { request, answer } : undefined, () => shown && toast.close(shown));
    shown = toast.show({
      title: `Discarded. Select text and press ${key}J to ask again`,
      action: again && { label: 'Show again', onClick: again },
    });
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      discard();
    } else if (withShortcutKey(event.nativeEvent) && event.key === 'Enter') {
      event.preventDefault();
      apply('replace');
    } else if (withShortcutKey(event.nativeEvent) && event.key.toLowerCase() === 'j') {
      // The prompt is already open, and the browser would take the key for itself.
      event.preventDefault();
    }
  }

  const place = usePlace(editor, popup, current);
  const label = reply.status === 'asking' ? 'Writing…' : 'Suggested rewrite';

  return createPortal(
    <div
      ref={popup}
      role="dialog"
      aria-label="Ask AI about the selected text"
      tabIndex={-1}
      className="writing-assist"
      style={{ position: 'fixed', ...place }}
      onKeyDown={onKeyDown}
    >
      <div className="writing-assist-ask">
        <span className="writing-assist-icon" aria-hidden="true">
          <AskIcon />
        </span>
        <input
          ref={field}
          className="writing-assist-field"
          type="text"
          aria-label="Ask AI to change the selection"
          placeholder="Ask AI to change this, or pick one below"
          value={typed}
          disabled={!online}
          onChange={(event) => setTyped(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing || withShortcutKey(event.nativeEvent)) return;
            event.preventDefault();
            ask({ label: null, text: typed });
          }}
        />
        <kbd className="writing-assist-key" aria-hidden="true">
          {key}J
        </kbd>
      </div>

      <div role="radiogroup" aria-label="Quick actions" className="writing-assist-actions">
        {quickActions.map((action) => (
          <button
            key={action.label}
            type="button"
            role="radio"
            aria-checked={request?.label === action.label}
            className="writing-assist-action"
            disabled={!online}
            onClick={() => ask({ label: action.label, text: action.request })}
          >
            {action.label}
          </button>
        ))}
      </div>

      <div className="writing-assist-body">
        {!online && <p className="writing-assist-note">You’re offline, so AI is paused. It comes back when you reconnect.</p>}
        {online && !intact && <p className="writing-assist-note">This text changed after you asked. Select it again and press {key}J.</p>}
        {reply.status === 'failed' && (
          <p role="alert" className="writing-assist-note">
            The AI couldn’t answer that. Try again.
          </p>
        )}
        {(reply.status === 'asking' || answer !== null) && (
          <div className="writing-assist-preview" aria-busy={reply.status === 'asking'}>
            <span className="writing-assist-preview-label">{label}</span>
            {answer !== null && asList && (
              <ul className="writing-assist-preview-list">
                {listItems(answer).map((item, at) => (
                  <li key={at}>{item}</li>
                ))}
              </ul>
            )}
            {answer !== null && !asList && <span className="writing-assist-preview-text">{answer}</span>}
          </div>
        )}
        {leaves && <p className="writing-assist-note">{leaves}</p>}
        <div className="writing-assist-buttons">
          <Button variant="primary" disabled={!canApply} onClick={() => apply('replace')}>
            Replace
            <kbd className="writing-assist-button-key" aria-hidden="true">
              {key}↵
            </kbd>
          </Button>
          <Button disabled={!canApply} onClick={() => apply('below')}>
            Insert below
          </Button>
          <Button disabled={!online || !request || reply.status === 'asking'} onClick={() => request && ask(request)}>
            <RetryIcon />
            Try again
          </Button>
          <span className="writing-assist-gap" />
          <Button variant="ghost" onClick={discard}>
            Discard
            <kbd className="writing-assist-button-key" aria-hidden="true">
              Esc
            </kbd>
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

const listed = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

function leavesOut({ links, tables, addresses }: LeftOut): string | null {
  const parts = [
    ...(links.length ? [`the ${links.length === 1 ? 'link' : 'links'} to ${listed(links)}`] : []),
    ...tables.map((header) => (header.length ? `the table of ${listed(header)}` : 'a table')),
    ...addresses,
  ];
  return parts.length ? `Leaves out ${parts.join(', and ')}.` : null;
}

function usePlace(editor: Editor, popup: React.RefObject<HTMLDivElement | null>, range: Range | null): CSSProperties {
  const [place, setPlace] = useState<CSSProperties>({ top: MARGIN, left: MARGIN });
  useLayoutEffect(() => {
    const measure = () => {
      if (!range || !popup.current) return;
      let start: { left: number; top: number };
      let end: { top: number; bottom: number };
      try {
        start = editor.view.coordsAtPos(range.from);
        end = editor.view.coordsAtPos(range.to);
      } catch {
        return;
      }
      const height = popup.current.offsetHeight;
      const width = popup.current.offsetWidth;
      const below = end.bottom + GAP;
      const above = start.top - GAP - height;
      const bottom = window.innerHeight - MARGIN;
      // Below the text where it fits, else above it, and always inside the window, over the text if need be.
      const wanted = below + height <= bottom ? below : above >= MARGIN ? above : bottom - height;
      const top = Math.max(MARGIN, Math.min(wanted, bottom - height));
      const left = Math.max(MARGIN, Math.min(start.left, window.innerWidth - MARGIN - width));
      setPlace((last) => (last.top === top && last.left === left ? last : { top, left }));
    };
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  });
  return place;
}

function AskIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 5h16v11H10l-5 4v-4H4z" />
    </svg>
  );
}

function RetryIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 12a8 8 0 1 1-2.3-5.7" />
      <path d="M20 4v4h-4" />
    </svg>
  );
}
