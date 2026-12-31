import { isDrawn, writeAsText, type Pasted } from '@memorylab/core';
import { Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';

/** Keeps what is pasted or dropped meaning what it did where the editor has no way to draw it, such as a power. */
export const PastedText = Extension.create({
  name: 'pastedText',
  addProseMirrorPlugins: () => [
    new Plugin({
      props: {
        transformPastedHTML: (html) => {
          if (!isDrawn(html)) return html;
          // A template holds rows of a table on their own, and loads nothing.
          const template = document.createElement('template');
          template.innerHTML = html;
          writeAsText(template.content as unknown as Pasted);
          return template.innerHTML;
        },
      },
    }),
  ],
});
