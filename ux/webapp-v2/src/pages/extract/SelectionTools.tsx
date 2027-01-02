import { useEditorState, type Editor } from '@tiptap/react';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';

import { useAi } from '../../ai/useAi';
import { BoldIcon } from '../../notes/toolbarIcons';
import { selectedText } from './pageText';
import type { Extraction } from './useExtraction';

const GAP = 8;

/** Extract notes and Bold, over the text selected in the page. */
export function SelectionTools({ editor, extraction }: { editor: Editor; extraction: Extraction }) {
  const ai = useAi();
  const { from, to, hasText, bold } = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      from: current.state.selection.from,
      to: current.state.selection.to,
      hasText: selectedText(current) !== '',
      bold: current.isActive('bold'),
    }),
  });
  const tools = useRef<HTMLDivElement>(null);
  // The editor keeps its selection once it loses the focus, but the tools go unless the focus went to them.
  const [away, setAway] = useState(false);
  useEffect(() => {
    const onFocus = () => setAway(false);
    const onBlur = ({ event }: { event: FocusEvent }) => {
      if (!tools.current?.contains(event.relatedTarget as Node | null)) setAway(true);
    };
    editor.on('focus', onFocus);
    editor.on('blur', onBlur);
    return () => {
      editor.off('focus', onFocus);
      editor.off('blur', onBlur);
    };
  }, [editor]);

  const [place, setPlace] = useState<CSSProperties>({});
  const shown = hasText && !away && editor.isEditable;
  useLayoutEffect(() => {
    if (!shown) return;
    const measure = () => {
      let start: { left: number; top: number };
      try {
        start = editor.view.coordsAtPos(from);
      } catch {
        return;
      }
      if (!tools.current) return;
      const top = Math.max(GAP, start.top - tools.current.offsetHeight - GAP);
      const left = Math.max(GAP, Math.min(start.left, window.innerWidth - GAP - tools.current.offsetWidth));
      setPlace((last) => (last.top === top && last.left === left ? last : { top, left }));
    };
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [shown, editor, from, to]);

  if (!shown) return null;
  const off = !extraction.online || !extraction.ready || extraction.state === 'extracting';

  return (
    <div
      ref={tools}
      role="toolbar"
      aria-label="Selection"
      className="extract-tools"
      style={place}
      // A press keeps the focus, and with it the selection, in the editor.
      onMouseDown={(event) => event.preventDefault()}
      onBlur={(event) => {
        if (!tools.current?.contains(event.relatedTarget) && event.relatedTarget !== editor.view.dom) setAway(true);
      }}
    >
      <button
        type="button"
        className="extract-tool extract-tool-main"
        disabled={off}
        title={extraction.online ? undefined : ai === 'off' ? 'AI is off' : 'Extracting notes needs a connection'}
        onClick={() => extraction.extract(selectedText(editor), 'selection')}
      >
        <ExtractIcon />
        Extract notes
      </button>
      <button
        type="button"
        className="extract-tool"
        aria-label="Bold"
        title="Bold"
        aria-pressed={bold}
        onClick={() => editor.chain().toggleBold().run()}
      >
        <BoldIcon />
      </button>
    </div>
  );
}

function ExtractIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 3h9l4 4v14H6z" />
      <path d="M12 11v6M9 14h6" />
    </svg>
  );
}
