import { Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';

// How long after taking the focus ProseMirror looks at the caret.
const looksAfterMs = 20;

/**
 * Keeps the caret where a click or a key has put it just as the editor takes the focus. The browser says where it is in
 * a task of its own, and ProseMirror, looking before that, puts the caret back where it last knew it.
 */
export const CaretOnFocus = Extension.create({
  name: 'caretOnFocus',
  addProseMirrorPlugins: () => [
    new Plugin({
      props: {
        handleDOMEvents: {
          focus: (view) => {
            // Set before ProseMirror's own timer and for as long, it runs just before that one.
            setTimeout(() => !view.isDestroyed && view.hasFocus() && view.dom.ownerDocument.dispatchEvent(new Event('selectionchange')), looksAfterMs);
            return false;
          },
        },
      },
    }),
  ],
});
