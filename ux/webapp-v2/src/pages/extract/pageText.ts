import type { Editor } from '@tiptap/core';

// Blocks and line breaks each start a new line.
const textBetween = (editor: Editor, from: number, to: number) => editor.state.doc.textBetween(from, to, '\n', '\n');

/** The text selected in the page, without its formatting. */
export const selectedText = (editor: Editor) =>
  textBetween(editor, editor.state.selection.from, editor.state.selection.to).trim();

/** The page's text, without its formatting. */
export const wholeText = (editor: Editor) => textBetween(editor, 0, editor.state.doc.content.size).trim();
