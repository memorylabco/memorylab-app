import type { ContentDocument } from '@memorylab/core';
import { useEffect, useRef, useState } from 'react';

import type { Storage } from '../storage/storage';
import { textKept } from '../update/typedText';
import { clearDraft, dropDraft, forgetDraft, saveText, writeDraft, type AdoptedDraft, type Page } from './drafts';
import { sameText, type NoteText } from './noteText';
import { useOpenEditor } from './openEditors';

export type { NoteText };

export type SaveStatus = 'new' | 'unsaved' | 'saved' | 'failed' | 'conflict';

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
  /** The text storage last confirmed, or null before a new note is created. */
  base: NoteText | null;
  inFlight: Map<number, NoteText>;
  replies: Set<Promise<unknown>>;
  /** The note as saved elsewhere, which this editor's edits would write over, until the user picks a version. */
  other: NoteText | null;
  /** How many times the user picked a version, so a reply to a save sent before the last pick is ignored. */
  picks: number;
  /** A taken-up draft left in place because this editor couldn't store its own copy. */
  source: AdoptedDraft | null;
};

const statusOf = (state: Saver): SaveStatus =>
  state.other
    ? 'conflict'
    : state.saved === state.edited
      ? 'saved'
      : state.failed && state.sent === state.saved
        ? 'failed'
        : 'unsaved';

const text = (value: unknown) => (typeof value === 'string' ? value : '');

const noteTextOf = (doc: ContentDocument): NoteText => ({ title: text(doc.title), content: text(doc.content) });

// The texts storage may hold that this editor knows of: anything else was saved elsewhere.
const basesOf = (state: Saver) => [...(state.base ? [state.base] : []), ...state.inFlight.values()];

/**
 * Saves a note's title and markdown after a pause in editing, and at once when the page hides or the editor goes away.
 * A new note is created as soon as it holds text, never before, and again at the next save if storage refused it.
 * Every edit is also kept as a draft until storage confirms it, since the page can't wait for a save as it closes.
 *
 * A change stored elsewhere is shown through `load` while this editor has no unsaved edits. Otherwise saving stops,
 * and `conflict` holds the other version until the user keeps theirs or takes it.
 */
export function useNoteSaver({
  storage,
  userId,
  id,
  isNew,
  read,
  hasText,
  onCreated,
  stored,
  load,
  adopted,
  page,
  deckId,
  textOf = noteTextOf,
}: {
  storage: Storage;
  userId: string;
  id: string;
  isNew: boolean;
  read: () => NoteText;
  hasText: () => boolean;
  onCreated: () => void;
  /** The note's title and markdown as storage holds them now. */
  stored: NoteText | undefined;
  load: (text: NoteText) => void;
  /** A draft, left by an editor of this note, that the editor opens with. */
  adopted?: AdoptedDraft;
  /** Set when the text is a page's, which saves as a page. */
  page?: Page;
  /** The deck a new note is created in. */
  deckId?: string;
  /** The title and text the editor holds of a stored document. */
  textOf?: (doc: ContentDocument) => NoteText;
}) {
  const [status, setStatus] = useState<SaveStatus>(adopted ? 'conflict' : isNew ? 'new' : 'saved');
  const [conflict, setConflict] = useState<NoteText | null>(adopted?.stored ?? null);
  // Whether storage refused an edit because the note had been deleted.
  const [dropped, setDropped] = useState(false);
  const latest = useRef({ storage, userId, id, read, hasText, onCreated, load });
  latest.current = { storage, userId, id, read, hasText, onCreated, load };
  const [opened] = useState(() => (adopted ? (adopted.draft.bases[0] ?? null) : isNew ? null : read()));
  const [editor] = useState(() => crypto.randomUUID());
  const saver = useRef<Saver>({
    created: isNew ? 'no' : 'yes',
    attempted: false,
    edited: adopted ? 1 : 0,
    sent: 0,
    saved: 0,
    failed: false,
    timer: 0,
    since: 0,
    base: opened,
    inFlight: new Map(),
    replies: new Set(),
    other: adopted?.stored ?? null,
    picks: 0,
    source: null,
  });

  const keepDraft = () => {
    const state = saver.current;
    const { userId, id, read } = latest.current;
    const kept = writeDraft(userId, id, {
      editor,
      revision: state.edited,
      text: read(),
      bases: basesOf(state),
      mayCreate: state.created !== 'yes',
      ...(page ? { page } : {}),
      ...(deckId ? { deckId } : {}),
    });
    textKept(editor, kept);
    return kept;
  };

  const setOther = (other: NoteText | null) => {
    saver.current.other = other;
    setConflict(other);
    setStatus(statusOf(saver.current));
  };

  const save = () => {
    const state = saver.current;
    window.clearTimeout(state.timer);
    if (state.sent === state.edited || state.other) return;
    const revision = state.edited;
    state.sent = revision;
    const { storage, userId, id, read, onCreated } = latest.current;
    const creating = state.created === 'no';
    if (creating) state.created = 'creating';
    const text = read();
    const bases = basesOf(state);
    const picks = state.picks;
    state.inFlight.set(revision, text);
    const reply = saveText(storage, userId, id, text, { bases, mayCreate: state.created !== 'yes', page, deckId }).then(
      (saved) => {
        if (creating) state.created = 'yes';
        state.inFlight.delete(revision);
        // A save sent before the user picked a version speaks for nothing on screen now.
        if (picks !== state.picks) return readAgain();
        if (saved.kind === 'conflict') {
          if (revision === state.sent) state.sent = state.saved;
          setOther(saved.stored);
          // The reply may be older than the note: another tab can have saved since.
          return readAgain();
        }
        // A note deleted elsewhere stays deleted, and its edits go with it.
        if (saved.kind === 'deleted') setDropped(true);
        if (revision > state.saved) state.base = text;
        state.saved = Math.max(state.saved, revision);
        if (state.saved === state.sent) state.failed = false;
        if (state.saved === state.edited) clearDrafts();
        setStatus(statusOf(state));
        readAgain();
      },
      () => {
        if (creating) state.created = 'no';
        state.inFlight.delete(revision);
        if (picks !== state.picks) return readAgain();
        // Only the latest write's failure leaves edits unsaved; a newer write carries the same text.
        if (revision === state.sent) {
          state.sent = state.saved;
          state.failed = true;
        }
        setStatus(statusOf(state));
      },
    );
    state.replies.add(reply);
    void reply.finally(() => state.replies.delete(reply));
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
    keepDraft();
    if (state.other) return;
    setStatus('unsaved');
    if (!state.attempted && state.created === 'no') return save();
    window.clearTimeout(state.timer);
    state.timer = window.setTimeout(save, Math.min(pause, Math.max(0, state.since + atMost - now)));
  };

  /** Saves the edits now, and resolves with the status once storage has answered every save sent. */
  const flush = async (): Promise<SaveStatus> => {
    const state = saver.current;
    save();
    while (state.replies.size > 0) await Promise.allSettled([...state.replies]);
    return statusOf(state);
  };

  /** Drops the edits not saved yet, and their drafts, as when the note is deleted. */
  const discard = () => {
    const state = saver.current;
    window.clearTimeout(state.timer);
    state.sent = state.saved = state.edited;
    state.failed = false;
    clearDrafts();
    setOther(null);
  };

  /** Saves this editor's version over the other one. */
  const keepMine = () => {
    const state = saver.current;
    if (!state.other) return;
    state.picks += 1;
    state.base = state.other;
    state.failed = false;
    // A new revision, so the save is sent even while an older one awaits its reply.
    state.edited += 1;
    setOther(null);
    keepDraft();
    save();
  };

  /** Shows the other version in place of this editor's unsaved edits, which are dropped. */
  const takeOther = () => {
    const state = saver.current;
    const other = state.other;
    if (!other) return;
    state.picks += 1;
    state.base = other;
    state.sent = state.saved = state.edited;
    state.failed = false;
    latest.current.load(other);
    clearDrafts();
    setOther(null);
    readAgain();
  };

  /** Shows the stored note if it was changed elsewhere. */
  const reconcile = (stored: NoteText | undefined) => {
    const state = saver.current;
    if (!stored || basesOf(state).some((text) => sameText(text, stored))) return;
    if (state.other) return setOther(stored);
    // With edits of its own unsaved, the editor's next save finds the change.
    if (state.saved !== state.edited || state.inFlight.size > 0) return;
    state.base = stored;
    latest.current.load(stored);
  };

  // A change stored while this editor's save awaited its reply was passed over, and the copy last read may predate the save.
  const readAgain = () => {
    const state = saver.current;
    if (!state.other && (state.saved !== state.edited || state.inFlight.size > 0)) return;
    const { storage, userId, id } = latest.current;
    const picks = state.picks;
    storage.read('getDocument', userId, id).then(
      (note) => note && picks === state.picks && reconcile(textOf(note)),
      () => undefined,
    );
  };

  // Storage has every edit of this editor's, or the user dropped them.
  const clearDrafts = () => {
    const state = saver.current;
    const { userId, id } = latest.current;
    clearDraft(userId, id, editor, state.edited);
    textKept(editor, true);
    if (state.source) forgetDraft(state.source);
    state.source = null;
  };

  useEffect(() => reconcile(stored), [stored?.title, stored?.content]);

  useEffect(() => {
    if (!adopted) return;
    if (keepDraft()) dropDraft(adopted.key);
    else saver.current.source = adopted;
  }, []);

  // A deleted note's last edits are only on screen.
  useEffect(() => {
    if (!dropped) return;
    textKept(editor, false);
    return () => textKept(editor, true);
  }, [dropped, editor]);

  useOpenEditor({ id, page: page !== undefined, text: read, flush });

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

  return { status, changed, conflict, dropped, keepMine, takeOther, flush, discard };
}
