import { pageContentText, pagePlainText, type ContentDocument } from '@memorylab/core';

import type { MessageAttachment } from './types';

/** What the screen shows, which Study AI reads with every message. */
export type ScreenContext = { title: string; linked: number; attachments: MessageAttachment[] };

/** The note, deck or page open. */
export type OpenDocument = { contentType: 'note' | 'deck' | 'page'; id: string };

/** A note's or page's title and text as the screen shows them, with what isn't saved yet. */
export type ShownText = { title: string; content: string };

const LINK = /\[\[([^\]|]+)\|[^\]]+\]\]/g;

const titleOf = (doc: Pick<ContentDocument, 'title'>, fallback: string) =>
  typeof doc.title === 'string' && doc.title.trim() ? doc.title : fallback;

const text = (value: unknown) => (typeof value === 'string' ? value : '');

function attachment(doc: ContentDocument, contentType: MessageAttachment['contentType'], title: string, content?: string): MessageAttachment {
  return { type: 'mention', id: doc.id, title, contentType, ...(content ? { content } : {}) };
}

/**
 * The open note and the notes it links to, the open deck, or the open page, read with `read`; or null once it is gone.
 * `shown` is its text on the screen, where that can differ from what is saved.
 */
export async function readScreenContext(
  read: (id: string) => Promise<ContentDocument | undefined>,
  { contentType, id }: OpenDocument,
  shown?: ShownText,
): Promise<ScreenContext | null> {
  const doc = await read(id);
  if (!doc || doc.contentType !== contentType) return null;

  if (contentType === 'note') {
    const note = { ...doc, ...shown };
    const title = titleOf(note, 'Untitled note');
    const ids = [...new Set([...text(note.content).matchAll(LINK)].map((match) => match[1]!))].filter((linked) => linked !== id);
    const linked = (await Promise.all(ids.map(read))).filter((other): other is ContentDocument => other?.contentType === 'note');
    return {
      title,
      linked: linked.length,
      attachments: [
        attachment(doc, 'note', title, text(note.content)),
        ...linked.map((other) => attachment(other, 'note', titleOf(other, 'Untitled note'), text(other.content))),
      ],
    };
  }
  if (contentType === 'deck') {
    // The model lists the deck's notes with its tools when it needs them.
    const title = titleOf(doc, 'Untitled deck');
    return { title, linked: 0, attachments: [attachment(doc, 'deck', title)] };
  }
  const page = shown ?? { title: doc.title, content: pageContentText(doc.content) };
  const title = titleOf(page, 'Untitled page');
  return { title, linked: 0, attachments: [attachment(doc, 'page', title, pagePlainText(page.content))] };
}

/** What follows the title of the note being read: how many notes it links to are read too. */
export const linkedToo = ({ linked }: ScreenContext) => (linked > 0 ? ` and ${linked} linked note${linked === 1 ? '' : 's'}` : '');
