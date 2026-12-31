import type { Editor } from '@tiptap/core';

/**
 * Puts the cursor in the editor and starts a chain of commands on it. TipTap's own focus command waits a frame, and a
 * key typed in that time would go elsewhere.
 */
export function focusNow(editor: Editor) {
  if (editor.view.hasFocus()) return editor.chain();
  editor.view.focus();
  return editor.chain().scrollIntoView();
}
