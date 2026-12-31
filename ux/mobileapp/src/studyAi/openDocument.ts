import { readScreenContext, type OpenDocument, type ScreenContext } from '@memorylab/agent/screenContext';
import { getDocument } from '@memorylab/storage';
import { useEffect, useState } from 'react';

import { appDatabase } from '@/storage/appDatabase';
import { onContentChanged, useUserId } from '@/storage/useContent';
import { messagePlace } from '@/writing/keptWriting';
import { shownOnScreen } from './onScreen';

/** Where the message being written over a document is kept, apart from the one written from +. */
export const messagePlaceOver = (open: OpenDocument | null) => (open ? `${messagePlace}/${open.contentType}/${open.id}` : messagePlace);

/** What Study AI was opened over, as it is now: a note as its form shows it. */
export async function readOpenDocument(userId: string, open: OpenDocument): Promise<ScreenContext | null> {
  const shown = open.contentType === 'note' ? await shownOnScreen(open.id) : undefined;
  return readScreenContext(async (id) => getDocument(appDatabase(), userId, id), open, shown);
}

/** What Study AI reads of the document it was opened over, read again after every write. */
export function useOpenDocument(open: OpenDocument | null): ScreenContext | null {
  const userId = useUserId();
  const [context, setContext] = useState<ScreenContext | null>(null);
  const { contentType, id } = open ?? {};
  useEffect(() => {
    if (!contentType || !id) return;
    let latest = 0;
    let stopped = false;
    const read = () => {
      const run = ++latest;
      readOpenDocument(userId, { contentType, id }).then(
        (next) => {
          if (!stopped && run === latest) setContext(next);
        },
        () => {},
      );
    };
    read();
    const unsubscribe = onContentChanged(read);
    return () => {
      stopped = true;
      unsubscribe();
    };
  }, [userId, contentType, id]);
  return context;
}
