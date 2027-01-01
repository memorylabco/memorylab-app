import type { ChainedCommands, Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { useEditorState } from '@tiptap/react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { useActiveOption, useCaretPopupPlace } from '../editor/caretPopup';
import { focusNow } from '../editor/focusNow';
import { BulletListIcon, CodeIcon, NumberedListIcon } from '../notes/toolbarIcons';
import { slashQuery, type SlashQuery } from './slashTrigger';
import '../components/popup.css';
import './SlashMenu.css';

type Format = { name: string; words: string; icon: ReactNode; apply: (chain: ChainedCommands, editor: Editor) => ChainedCommands };

const heading = (level: 1 | 2 | 3): Format => ({
  name: `Heading ${level}`,
  words: `heading ${level} h${level}`,
  icon: <span className="slash-menu-letter">H{level}</span>,
  apply: (chain) => chain.setHeading({ level }),
});

/** The list the caret's line is an item of, by the name of its kind. */
function listAround({ state }: Editor) {
  const { $from } = state.selection;
  return $from.node(-1)?.type.name === 'listItem' ? $from.node(-2).type.name : null;
}

// Out of a list of the other kind first, as changing that one's kind would change its other lines.
const list = (kind: 'bulletList' | 'orderedList') => (chain: ChainedCommands, editor: Editor) => {
  const around = listAround(editor);
  if (around === kind) return chain;
  const out = around ? chain.clearNodes() : chain;
  return kind === 'bulletList' ? out.toggleBulletList() : out.toggleOrderedList();
};

const formats: Format[] = [
  heading(1),
  heading(2),
  heading(3),
  { name: 'Bulleted list', words: 'bulleted list ul', icon: <BulletListIcon />, apply: list('bulletList') },
  { name: 'Numbered list', words: 'numbered list ordered ol', icon: <NumberedListIcon />, apply: list('orderedList') },
  { name: 'Code', words: 'code block', icon: <CodeIcon />, apply: (chain) => chain.setCodeBlock() },
];

/** The formats with a word starting with each word typed. */
const matching = (query: string) => {
  const typed = query.toLowerCase().split(/\s+/).filter(Boolean);
  return formats.filter(({ words }) => typed.every((start) => words.split(' ').some((word) => word.startsWith(start))));
};

const sameQuery = (a: SlashQuery | null, b: SlashQuery | null) => a?.from === b?.from && a?.to === b?.to && a?.query === b?.query;

/** The `/` menu, open while what is typed after a `/` on an empty line matches a format. */
export function SlashMenu({ editor }: { editor: Editor }) {
  const query = useEditorState({
    editor,
    selector: ({ editor: current }) => (current.isFocused ? slashQuery(current.state) : null),
    equalityFn: sameQuery,
  });
  const found = query ? matching(query.query) : [];
  return query && found.length > 0 ? <OpenMenu editor={editor} query={query} found={found} /> : null;
}

function OpenMenu({ editor, query, found }: { editor: Editor; query: SlashQuery; found: Format[] }) {
  const id = useId();
  const [picked, setPicked] = useState<string | null>(null);
  const highlighted = Math.max(0, found.findIndex((format) => format.name === picked));
  const optionId = (index: number) => `${id}-${index}`;

  const choose = (format: Format) => {
    // As an edit of its own, so Undo gives the / back.
    editor.view.dispatch(closeHistory(editor.state.tr));
    format.apply(focusNow(editor).deleteRange({ from: query.from, to: query.to }), editor).run();
  };

  const latest = useRef({ found, highlighted, choose });
  latest.current = { found, highlighted, choose };

  useEffect(() => {
    const trigger = editor.storage.slashTrigger;
    const onKeyDown = (event: KeyboardEvent) => {
      const { found: now, highlighted: at, choose: pick } = latest.current;
      if (event.key === 'Enter') pick(now[at]!);
      else setPicked(now[(at + (event.key === 'ArrowDown' ? 1 : -1) + now.length) % now.length]!.name);
      return true;
    };
    trigger.onKeyDown = onKeyDown;
    return () => {
      if (trigger.onKeyDown === onKeyDown) trigger.onKeyDown = null;
    };
  }, [editor]);

  useActiveOption(editor, `${id}-list`, optionId(highlighted));

  const popup = useRef<HTMLDivElement>(null);
  const place = useCaretPopupPlace(editor, query, popup, popup);

  return createPortal(
    // The editor keeps the focus while the menu is used with the mouse.
    <div
      ref={popup}
      id={`${id}-list`}
      role="listbox"
      aria-label="Format this line"
      className="slash-menu"
      style={place}
      onMouseDown={(event) => event.preventDefault()}
    >
      {found.map((format, index) => (
        <div
          key={format.name}
          id={optionId(index)}
          role="option"
          aria-label={format.name}
          aria-selected={index === highlighted}
          data-highlighted={index === highlighted || undefined}
          className="ml-popup-item"
          onMouseMove={() => index !== highlighted && setPicked(format.name)}
          onClick={() => choose(format)}
        >
          <span className="slash-menu-icon" aria-hidden="true">
            {format.icon}
          </span>
          <span>{format.name}</span>
        </div>
      ))}
    </div>,
    document.body,
  );
}
