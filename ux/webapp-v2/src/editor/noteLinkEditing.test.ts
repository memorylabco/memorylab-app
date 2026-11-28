import { Editor } from '@tiptap/core';
import { afterEach, describe, expect, it } from 'vitest';

import { noteExtensions, writeNoteMarkdown } from './noteMarkdown';
import { NoteLinkEditing } from './noteLinkEditing';

const editors: Editor[] = [];

afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy());
});

function opened(markdown: string) {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: noteExtensions({ editing: [NoteLinkEditing] }),
    content: markdown,
    contentType: 'markdown',
  });
  editors.push(editor);
  return editor;
}

// The position just after the first occurrence of `text` in the note's text, brackets included.
function after(editor: Editor, text: string) {
  let found = -1;
  editor.state.doc.descendants((node, pos) => {
    if (found >= 0 || !node.isText) return;
    const at = editor.state.doc.textBetween(pos, editor.state.doc.content.size, '\n').indexOf(text);
    if (at >= 0) found = pos + at + text.length;
  });
  return found;
}

const caretAt = (editor: Editor, pos: number) => editor.commands.setTextSelection(pos);

function press(editor: Editor, key: string) {
  editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

// As a keystroke reaches the editor: through its text input handlers, or inserted as typed if none takes it.
function type(editor: Editor, text: string) {
  const { view } = editor;
  const { from, to } = view.state.selection;
  const handled = view.someProp('handleTextInput', (handle) => handle(view, from, to, text, () => view.state.tr.insertText(text, from, to)));
  if (!handled) view.dispatch(view.state.tr.insertText(text, from, to));
}

describe('a note link while editing', () => {
  it('takes text typed at the end of its text', () => {
    const editor = opened('See [[n2|Estar]] next');
    caretAt(editor, after(editor, '[[Estar'));

    type(editor, 's');

    expect(editor.view.dom.querySelector('.note-link')).toHaveTextContent(/^Estars$/);
    expect(writeNoteMarkdown(editor)).toBe('See [[n2|Estars]] next');
  });

  it('steps over its closing brackets on the right arrow, so text typed then follows it', () => {
    const editor = opened('See [[n2|Estar]] next');
    caretAt(editor, after(editor, '[[Estar'));

    press(editor, 'ArrowRight');
    type(editor, '!');

    expect(writeNoteMarkdown(editor)).toBe('See [[n2|Estar]]! next');
  });

  it('steps over its opening brackets on the left arrow, so text typed then comes before it', () => {
    const editor = opened('See [[n2|Estar]] next');
    caretAt(editor, after(editor, 'See [['));

    press(editor, 'ArrowLeft');
    type(editor, 'x');

    expect(writeNoteMarkdown(editor)).toBe('See x[[n2|Estar]] next');
  });

  it('becomes plain text when one of its brackets is deleted', () => {
    const editor = opened('See [[n2|Estar]] next');
    const end = after(editor, '[[Estar]]');

    editor.commands.deleteRange({ from: end - 1, to: end });

    expect(writeNoteMarkdown(editor)).toBe('See [[Estar] next');
  });

  it('leaves its closing brackets as plain text when its opening brackets and text are deleted', () => {
    const editor = opened('See [[n2|Estar]] next');

    editor.commands.deleteRange({ from: after(editor, 'See '), to: after(editor, '[[Estar') });

    expect(editor.view.dom.querySelector('.note-link-bracket')).toBeNull();
    expect(writeNoteMarkdown(editor)).toBe('See ]] next');
  });
});

describe('two note links side by side', () => {
  it('step the left arrow over the second link and then into the first', () => {
    const editor = opened('[[n1|A]][[n2|B]]');
    caretAt(editor, after(editor, ']][['));

    press(editor, 'ArrowLeft');
    press(editor, 'ArrowLeft');
    type(editor, 'x');

    expect(writeNoteMarkdown(editor)).toBe('[[n1|Ax]][[n2|B]]');
  });
});
