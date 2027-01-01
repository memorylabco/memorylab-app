import type { Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { useEditorState } from '@tiptap/react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { useActiveOption, useCaretPopupPlace } from '../editor/caretPopup';
import { focusNow } from '../editor/focusNow';
import { BulletListIcon, CodeIcon, NumberedListIcon } from '../notes/toolbarIcons';
import { formatLine, type LineFormat } from './formatLine';
import { slashQuery, type SlashQuery } from './slashTrigger';
import '../components/popup.css';
import './SlashMenu.css';

type Format = { name: string; words: string; icon: ReactNode; format: LineFormat };

const heading = (level: 1 | 2 | 3): Format => ({
  name: `Heading ${level}`,
  words: `heading ${level} h${level}`,
  icon: <span className="slash-menu-letter">H{level}</span>,
  format: { heading: level },
});

const formats: Format[] = [
  heading(1),
  heading(2),
  heading(3),
  { name: 'Bulleted list', words: 'bulleted list ul', icon: <BulletListIcon />, format: 'bulletList' },
  { name: 'Numbered list', words: 'numbered list ordered ol', icon: <NumberedListIcon />, format: 'orderedList' },
  { name: 'Code', words: 'code block', icon: <CodeIcon />, format: 'codeBlock' },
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

  const choose = ({ format }: Format) => {
    focusNow(editor).run();
    // As an edit of its own, before what is typed next, so Undo gives the / back.
    editor.view.dispatch(closeHistory(formatLine(editor.state, format)).scrollIntoView());
    editor.view.dispatch(closeHistory(editor.state.tr));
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
