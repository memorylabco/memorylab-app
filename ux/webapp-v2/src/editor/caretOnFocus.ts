import { Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';

// What ProseMirror keeps of its focus, which its types leave out.
type Focusing = { focused: boolean; domObserver: { stop: () => void; start: () => void } };

/**
 * Keeps the caret where a click or a key has put it just as the editor takes the focus. The browser says where it is in
 * a task of its own. ProseMirror looks 20 ms after the focus, and where the browser hasn't said by then, puts the caret
 * back where it last knew it. This takes the place of that look, and asks the browser first.
 */
export const CaretOnFocus = Extension.create({
  name: 'caretOnFocus',
  addProseMirrorPlugins: () => [
    new Plugin({
      props: {
        handleDOMEvents: {
          focus: (view) => {
            const focusing = view as unknown as Focusing;
            if (focusing.focused) return false;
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
  const { anchorNode } = view.dom.ownerDocument.getSelection() ?? {};
  if (anchorNode && view.dom.contains(anchorNode)) view.dom.ownerDocument.dispatchEvent(new Event('selectionchange'));
  else view.focus();
}
