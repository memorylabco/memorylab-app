import { Extension } from '@tiptap/core';
import type { Slice } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';

type ImagesLeftOutOptions = { onLeftOut: ((message: string) => void) | null };

const IMAGE = /<img\b/i;

const hasText = (slice: Slice) => slice.content.textBetween(0, slice.content.size, ' ', ' ').trim() !== '';

const holdsImageFile = (data: DataTransfer | null) =>
  Array.from(data?.items ?? []).some((item) => item.kind === 'file' && item.type.startsWith('image/'));

/** Says what a note left out of something pasted or dropped into it that held images, which a note can't hold. */
export const ImagesLeftOut = Extension.create<ImagesLeftOutOptions>({
  name: 'imagesLeftOut',

  addOptions: () => ({ onLeftOut: null }),

  addProseMirrorPlugins() {
    const { options } = this;
    const say = (text: boolean) =>
      options.onLeftOut?.(text ? 'Notes can’t hold images, so only the text was pasted.' : 'Notes can’t hold images.');
    // The clipboard's HTML is read before the paste is handled, and a drop's too.
    let imageInHtml = false;
    return [
      new Plugin({
        props: {
          transformPastedHTML: (html) => {
            imageInHtml = IMAGE.test(html);
            return html;
          },
          handlePaste: (_view, event, slice) => {
            if (imageInHtml || holdsImageFile(event.clipboardData)) say(hasText(slice));
            imageInHtml = false;
            return false;
          },
          handleDrop: () => {
            imageInHtml = false;
            return false;
          },
          handleDOMEvents: {
            // Told before the editor works out where the drop lands, which it may not.
            drop: (_view, event) => {
              const data = event.dataTransfer;
              if (holdsImageFile(data) || IMAGE.test(data?.getData('text/html') ?? '')) say(!!data?.getData('text/plain').trim());
              return false;
            },
          },
        },
      }),
    ];
  },
});
