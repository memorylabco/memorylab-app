import type { Editor } from '@tiptap/react';

const oneLine = (text: string) => text.replace(/\s+/g, (space) => (/[\r\n]/.test(space) ? ' ' : space));

/** A note's or page's title, wrapped onto as many lines as it needs but written as one; Enter goes to the text. */
export function TitleField({
  label,
  placeholder,
  value,
  onChange,
  editor,
  autoFocus,
  readOnly,
  drafted,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (title: string) => void;
  editor: Editor;
  autoFocus?: boolean;
  readOnly?: boolean;
  /** Whether what is typed is kept as a draft. */
  drafted: boolean;
}) {
  const shown = oneLine(value);
  return (
    <div className="note-title" data-title={shown}>
      <textarea
        rows={1}
        data-drafted={drafted || undefined}
        aria-label={label}
        placeholder={placeholder}
        autoFocus={autoFocus}
        value={shown}
        readOnly={readOnly}
        onPaste={(event) => {
          const text = event.clipboardData.getData('text/plain');
          // Undo can't take out text a script sets, only text it inserts.
          if (oneLine(text) !== text && document.execCommand?.('insertText', false, oneLine(text))) event.preventDefault();
        }}
        onChange={({ target: field }) => {
          const title = oneLine(field.value);
          if (title !== field.value) {
            // React would set the changed text itself, leaving the caret at its end.
            const caret = oneLine(field.value.slice(0, field.selectionStart)).length;
            field.value = title;
            field.setSelectionRange(caret, caret);
          }
          onChange(title);
        }}
        onKeyDown={(event) => {
          // Safari has already ended the composition when it sends the Enter that picks a word, with this key code.
          if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229) return;
          event.preventDefault();
          editor.commands.setTextSelection(0);
          // TipTap's own focus command waits a frame, and a key typed in that time would go to the title.
          editor.view.focus();
        }}
      />
    </div>
  );
}
