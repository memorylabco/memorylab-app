import { Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';

// What ProseMirror keeps of its focus, which its types leave out.
type Focusing = { focused: boolean; domObserver: { stop: () => void; start: () => void }; input: { mouseDown: object | null } };

/**
 * Keeps the caret where a click or a key has put it just as the editor takes the focus. The browser says where it is in
 * a task of its own. ProseMirror looks 20 ms after the focus, and where the browser hasn't said by then, puts the caret
 * back where it last knew it. This takes the place of that look, and asks the browser first.
 */
export const CaretOnFocus = Extension.create({
  name: 'caretOnFocus',
  // A plugin that redraws on focus has ProseMirror put the caret back, so this asks the browser before any does.
  priority: 1000,
  addProseMirrorPlugins: () => [
    new Plugin({
      props: {
        handleDOMEvents: {
          focus: (view) => {
            const focusing = view as unknown as Focusing;
            if (focusing.focused) return false;
            // Firefox has moved the caret to the click by now.
            if (focusing.input.mouseDown) askForCaret(view);
            focusing.domObserver.stop();
            view.dom.classList.add('ProseMirror-focused');
            focusing.domObserver.start();
            // ProseMirror sets no timer for an editor it knows is focused.
            focusing.focused = true;
            setTimeout(() => lookAtCaret(view), 20);
            return false;
          },
        },
      },
    }),
  ],
});

function lookAtCaret(view: EditorView) {
  if (view.isDestroyed || !view.hasFocus()) return;
  if (!askForCaret(view)) view.focus();
}

// Whether the browser has the caret in the editor, which then takes it from there.
function askForCaret(view: EditorView): boolean {
  const { anchorNode } = view.dom.ownerDocument.getSelection() ?? {};
  if (!anchorNode || !view.dom.contains(anchorNode)) return false;
  view.dom.ownerDocument.dispatchEvent(new Event('selectionchange'));
  return true;
}
