import { Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';

/**
 * Keeps the caret where the click that gives the editor the focus put it. The browser tells the editor in a task of its
 * own, and 20 ms after taking the focus ProseMirror puts the caret back where it last knew it, at the start.
 */
export const ClickedCaret = Extension.create({
  name: 'clickedCaret',
  addProseMirrorPlugins: () => [
    new Plugin({
      props: {
        handleDOMEvents: {
          mousedown: (view) => {
            if (view.hasFocus()) return false;
            // By then the browser has put the caret in, as it does that before anything else runs.
            setTimeout(() => !view.isDestroyed && view.hasFocus() && view.dom.ownerDocument.dispatchEvent(new Event('selectionchange')));
            return false;
          },
        },
      },
    }),
  ],
});
