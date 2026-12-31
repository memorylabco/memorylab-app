import { FORMULA_IMAGE } from '@memorylab/core';
import { Extension } from '@tiptap/core';
import type { Slice } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';

type ImagesLeftOutOptions = { place: 'Notes' | 'Pages'; onLeftOut: ((message: string) => void) | null };

const hasText = (slice: Slice) => slice.content.textBetween(0, slice.content.size, ' ', ' ').trim() !== '';

const holdsImageFile = (data: DataTransfer | null) =>
  Array.from(data?.items ?? []).some((item) => item.kind === 'file' && item.type.startsWith('image/'));

// An image the HTML would show, read in an inert template, so one in a comment or an attribute isn't counted.
function holdsImage(document: Document, html: string) {
  if (!/<img\b/i.test(html)) return false;
  const template = document.createElement('template');
  template.innerHTML = html;
  // A formula drawn as an image goes in as the formula it says it is.
  return template.content.querySelector(`img:not(${FORMULA_IMAGE})`) !== null;
}

/** Says what a note or a page left out of something pasted or dropped into it that held images, which it can't hold. */
export const ImagesLeftOut = Extension.create<ImagesLeftOutOptions>({
  name: 'imagesLeftOut',

  addOptions: () => ({ place: 'Notes', onLeftOut: null }),

  addProseMirrorPlugins() {
    const { options } = this;
    const say = (text: boolean) =>
      options.onLeftOut?.(`${options.place} can’t hold images${text ? ', so only the text was pasted' : ''}.`);
    // HTML put in by the editor's `pasteHTML` comes with no clipboard, so it is seen on its way in.
    let pastedHtml = '';
    // A drop's images are seen before the editor reads it, and said once it knows what went in.
    let droppedImages = false;
    return [
      new Plugin({
        props: {
          transformPastedHTML: (html) => {
            pastedHtml = html;
            return html;
          },
          handlePaste: (view, event, slice) => {
            const html = event.clipboardData ? event.clipboardData.getData('text/html') : pastedHtml;
            pastedHtml = '';
            const images = holdsImage(view.dom.ownerDocument, html) || holdsImageFile(event.clipboardData);
            if (images) say(hasText(slice));
            // Images alone leave the editor nothing to put in, and it would try the paste again.
            return images && slice.content.size === 0;
          },
          handleDrop: (_view, _event, slice) => {
            if (droppedImages) say(hasText(slice));
            droppedImages = false;
            pastedHtml = '';
            return false;
          },
          handleDOMEvents: {
            drop: (view, event) => {
              const data = event.dataTransfer;
              droppedImages = holdsImageFile(data) || holdsImage(view.dom.ownerDocument, data?.getData('text/html') ?? '');
              return false;
            },
          },
        },
      }),
    ];
  },
});
