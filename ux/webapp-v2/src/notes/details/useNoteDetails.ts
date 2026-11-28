import type { ContentDocument } from '@memorylab/core';
import { useRef, useState } from 'react';

import { useQuery, useStorage } from '../../storage/StorageProvider';

// `until` is the newest save's updatedAt: a read older than that hasn't seen the changes yet.
type Pending = { fields: Partial<ContentDocument>; writing: number; until: number };

const showsPending = (pending: Pending, stored: ContentDocument | undefined) =>
  pending.writing > 0 || (stored?.updatedAt ?? 0) < pending.until;

/**
 * The note as stored, with the panel's changes shown until a read includes them. Each change writes only its own
 * fields, so it leaves the editor's title and text alone, and the editor's saves leave it alone.
 */
export function useNoteDetails(userId: string, id: string) {
  const storage = useStorage();
  const { data: stored } = useQuery('getDocument', userId, id);
  const [pending, setPending] = useState<Pending>({ fields: {}, writing: 0, until: 0 });
  const [failed, setFailed] = useState(false);
  const latest = useRef({ pending, stored });
  latest.current.stored = stored;

  const update = (next: (current: Pending) => Pending) => {
    latest.current.pending = next(latest.current.pending);
    setPending(latest.current.pending);
  };

  /** Resolves to whether the change was saved. */
  const change = (fields: Partial<ContentDocument>): Promise<boolean> => {
    setFailed(false);
    update((current) => ({
      fields: { ...(showsPending(current, latest.current.stored) ? current.fields : {}), ...fields },
      writing: current.writing + 1,
      until: current.until,
    }));
    return storage.write('updateDocument', userId, id, fields).then(
      (saved) => {
        update((current) => ({
          ...current,
          writing: current.writing - 1,
          until: Math.max(current.until, saved.updatedAt),
        }));
        return true;
      },
      () => {
        update((current) => ({ ...current, writing: current.writing - 1 }));
        setFailed(true);
        return false;
      },
    );
  };

  const note = stored && showsPending(pending, stored) ? { ...stored, ...pending.fields } : stored;
  return { note, change, failed };
}
