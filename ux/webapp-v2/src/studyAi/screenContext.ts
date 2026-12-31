import type { MessageAttachment } from '@memorylab/agent';
import { pageContentText, pagePlainText, type ContentDocument } from '@memorylab/core';
import { useEffect, useState } from 'react';

import type { Place } from '../frame/place';
import type { Storage } from '../storage/storage';
import { textOnScreen } from './onScreen';
import { useStorage } from '../storage/StorageProvider';

/** What the screen shows, which Study AI reads with every message. */
export type ScreenContext = { title: string; linked: number; attachments: MessageAttachment[] };

const LINK = /\[\[([^\]|]+)\|[^\]]+\]\]/g;

const titleOf = (doc: ContentDocument, fallback: string) =>
  typeof doc.title === 'string' && doc.title.trim() ? doc.title : fallback;

const text = (value: unknown) => (typeof value === 'string' ? value : '');

function attachment(doc: ContentDocument, contentType: MessageAttachment['contentType'], title: string, content?: string): MessageAttachment {
  return { type: 'mention', id: doc.id, title, contentType, ...(content ? { content } : {}) };
}

async function linkedNotes(storage: Storage, userId: string, note: ContentDocument) {
  const ids = [...new Set([...text(note.content).matchAll(LINK)].map((match) => match[1]!))].filter((id) => id !== note.id);
  const docs = await Promise.all(ids.map((id) => storage.read('getDocument', userId, id)));
  return docs.filter((doc): doc is ContentDocument => doc?.contentType === 'note');
}

/** The open note and the notes it links to, the open deck, or the open page; or null on any other screen. */
export async function readScreenContext(storage: Storage, userId: string, place: Place): Promise<ScreenContext | null> {
  const id = place.screen === 'note' ? place.noteId : place.screen === 'deck' ? place.deckId : place.screen === 'page' ? place.pageId : null;
  if (!id) return null;
  const doc = await storage.read('getDocument', userId, id);
  if (!doc || doc.contentType !== place.screen) return null;

  if (place.screen === 'note') {
    const shown = { ...doc, ...textOnScreen(doc.id) };
    const title = titleOf(shown, 'Untitled note');
    const linked = await linkedNotes(storage, userId, shown);
    return {
      title,
      linked: linked.length,
      attachments: [
        attachment(doc, 'note', title, text(shown.content)),
        ...linked.map((note) => attachment(note, 'note', titleOf(note, 'Untitled note'), text(note.content))),
      ],
    };
  }
  if (place.screen === 'deck') {
    // The model lists the deck's notes with its tools when it needs them.
    const title = titleOf(doc, 'Untitled deck');
    return { title, linked: 0, attachments: [attachment(doc, 'deck', title)] };
  }
  const page = textOnScreen(doc.id) ?? { title: doc.title, content: pageContentText(doc.content) };
  const title = titleOf({ ...doc, title: page.title }, 'Untitled page');
  const content = pagePlainText(page.content);
  return { title, linked: 0, attachments: [attachment(doc, 'page', title, content)] };
}

/** The screen's context to send with a message, as it is when asked for. */
export async function screenToSend(storage: Storage, userId: string, place: Place) {
  const context = await readScreenContext(storage, userId, place).catch(() => null);
  return { context, attachments: context?.attachments ?? [] };
}

/** A question asked before the panel could take it, with the thread it goes in, or null for a new one, and the screen it was asked on. */
export type EarlyQuestion = { text: string; thread: string | null; screen: ReturnType<typeof screenToSend> };

/** The screen's context as it is now, read again after every write. */
export function useScreenContext(userId: string, place: Place): ScreenContext | null {
  const storage = useStorage();
  const [context, setContext] = useState<ScreenContext | null>(null);
  const key = JSON.stringify(place);

  useEffect(() => {
    let latest = 0;
    let stopped = false;
    const read = () => {
      const run = ++latest;
      readScreenContext(storage, userId, place).then(
        (next) => {
          if (!stopped && run === latest) setContext(next);
        },
        () => {},
      );
    };
    read();
    const unsubscribe = storage.onChange(read);
    return () => {
      stopped = true;
      unsubscribe();
    };
  }, [storage, userId, key]);

  return context;
}
