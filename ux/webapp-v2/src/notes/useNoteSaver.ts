import { useEffect, useRef, useState } from 'react';

import type { Storage } from '../storage/storage';

export type NoteText = { title: string; content: string };

export type SaveStatus = 'new' | 'unsaved' | 'saved' | 'failed';

// A pause this long in typing saves, and typing without one still saves this often.
const pause = 800;
const atMost = 5000;

// Edits are counted, so a reply says which edits it saved and an older reply can't speak for a newer edit.
type Saver = {
  created: 'no' | 'creating' | 'yes';
  attempted: boolean;
  edited: number;
  sent: number;
  saved: number;
  failed: boolean;
  timer: number;
  since: number;
};

const statusOf = (state: Saver): SaveStatus =>
  state.saved === state.edited ? 'saved' : state.failed && state.sent === state.saved ? 'failed' : 'unsaved';

/**
 * Saves a note's title and markdown after a pause in editing, and at once when the page hides or the editor goes away.
 * A new note is created as soon as it holds text, never before, and again at the next save if storage refused it.
 */
export function useNoteSaver({
  storage,
  userId,
  id,
  isNew,
  read,
  hasText,
  onCreated,
}: {
  storage: Storage;
  userId: string;
  id: string;
  isNew: boolean;
  read: () => NoteText;
  hasText: () => boolean;
  onCreated: () => void;
}) {
  const [status, setStatus] = useState<SaveStatus>(isNew ? 'new' : 'saved');
  const latest = useRef({ storage, userId, id, read, hasText, onCreated });
  latest.current = { storage, userId, id, read, hasText, onCreated };
  const saver = useRef<Saver>({
    created: isNew ? 'no' : 'yes',
    attempted: false,
    edited: 0,
    sent: 0,
    saved: 0,
    failed: false,
    timer: 0,
    since: 0,
  });

  const save = () => {
    const state = saver.current;
    window.clearTimeout(state.timer);
    if (state.sent === state.edited) return;
    const revision = state.edited;
    state.sent = revision;
    const { storage, userId, id, read, onCreated } = latest.current;
    const creating = state.created === 'no';
    if (creating) state.created = 'creating';
    const write = creating
      ? storage.write('createNote', userId, id, { ...read(), tags: [], topicId: null })
      : storage.write('updateDocument', userId, id, read());
    write.then(
      () => {
        if (creating) state.created = 'yes';
        state.saved = Math.max(state.saved, revision);
        if (state.saved === state.sent) state.failed = false;
        setStatus(statusOf(state));
      },
      () => {
        if (creating) state.created = 'no';
        // Only the latest write's failure leaves edits unsaved; a newer write carries the same text.
        if (revision === state.sent) {
          state.sent = state.saved;
          state.failed = true;
        }
        setStatus(statusOf(state));
      },
    );
    if (creating && !state.attempted) {
      state.attempted = true;
      onCreated();
    }
  };

  const changed = () => {
    const state = saver.current;
    if (state.created === 'no' && !latest.current.hasText()) return;
    const now = Date.now();
    if (state.sent === state.edited) state.since = now;
    state.edited += 1;
    setStatus('unsaved');
    if (!state.attempted && state.created === 'no') return save();
    window.clearTimeout(state.timer);
    state.timer = window.setTimeout(save, Math.min(pause, Math.max(0, state.since + atMost - now)));
  };

  const saveRef = useRef(save);
  saveRef.current = save;

  useEffect(() => {
    const onPageHide = () => saveRef.current();
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      saveRef.current();
    };
  }, []);

  return { status, changed };
}
