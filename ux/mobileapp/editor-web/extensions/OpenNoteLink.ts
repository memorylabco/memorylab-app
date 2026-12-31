import { Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';

/** Tells the app which linked note was tapped. A tap on the brackets beside a link places the cursor there. */
export const OpenNoteLink = Extension.create<{ onOpen: (link: { noteId: string; title: string }) => void }>({
  name: 'openNoteLink',

  addOptions: () => ({ onOpen: () => {} }),

  addProseMirrorPlugins() {
    const { options } = this;
    return [
      new Plugin({
        props: {
          handleDOMEvents: {
            click(_view, event) {
              const link = event.target instanceof Element ? event.target.closest('.note-link[data-note-id]') : null;
              if (link) options.onOpen({ noteId: link.getAttribute('data-note-id')!, title: link.textContent ?? '' });
              return false;
            },
          },
        },
      }),
    ];
  },
});
