import { readScreenContext as readContext, type OpenDocument, type ScreenContext } from '@memorylab/agent/screenContext';
import { useEffect, useState } from 'react';

import type { Place } from '../frame/place';
import type { Storage } from '../storage/storage';
import { textOnScreen } from './onScreen';
import { useStorage } from '../storage/StorageProvider';

export type { ScreenContext };

export function openIn(place: Place): OpenDocument | null {
  switch (place.screen) {
    case 'note':
      return { contentType: 'note', id: place.noteId };
    case 'deck':
      return { contentType: 'deck', id: place.deckId };
    case 'page':
      return { contentType: 'page', id: place.pageId };
    default:
      return null;
  }
}

/** The open note and the notes it links to, the open deck, or the open page; or null on any other screen. */
async function readScreenContext(storage: Storage, userId: string, place: Place): Promise<ScreenContext | null> {
  const open = openIn(place);
  if (!open) return null;
  return readContext((id) => storage.read('getDocument', userId, id), open, textOnScreen(open.id));
}

/** The screen a question is asked on, and its context, as they are when this is called. */
export type AskedOn = { place: Place; context: Promise<ScreenContext | null> };

export const screenNow = (storage: Storage, userId: string, place: Place): AskedOn => ({
  place,
  context: readScreenContext(storage, userId, place).catch(() => null),
});

/** A question asked before the panel could take it. It goes in `thread`, or in a new one when that is null. */
export type EarlyQuestion = { text: string; thread: string | null; screen: AskedOn };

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
