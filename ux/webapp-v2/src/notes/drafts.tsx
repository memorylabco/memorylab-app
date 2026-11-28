import { useEffect, useState, type ReactNode } from 'react';

import { useAuth } from '../auth/AuthProvider';
import { useStorage } from '../storage/StorageProvider';
import type { Storage } from '../storage/storage';
import type { NoteText, NoteTextSaved } from './noteText';

/**
 * An editor's text that storage hasn't confirmed, kept in localStorage because a page can write there as it closes,
 * while the storage worker dies with the page.
 */
export type Draft = {
  editor: string;
  revision: number;
  text: NoteText;
  /** The stored texts the draft may be saved over: the last one the editor saved, and those it has sent since. */
  bases: NoteText[];
  /** Whether the note may not be in storage yet, as a new note's first save may not have landed. */
  mayCreate: boolean;
  /** The lock manager's id for the page that wrote it, once known. */
  client?: string;
};

type Entry = { key: string; userId: string; noteId: string; tab: string };

const prefix = 'memorylab-draft/';
const tab = crypto.randomUUID();
const tabLock = (id: string) => `memorylab-tab/${id}`;
const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;

let client: string | undefined;

// Held for the page's life, so another tab can tell this one's drafts were left behind. A tab restoring them holds
// it too, so only the page's own client holding it means the page is open.
void locks?.request(tabLock(tab), () => {
  void locks.query().then(({ held = [] }) => {
    client = held.find((lock) => lock.name === tabLock(tab))?.clientId;
  });
  return new Promise<void>(() => {});
});

const keyOf = (userId: string, noteId: string, owner: string) =>
  `${prefix}${encodeURIComponent(userId)}/${encodeURIComponent(noteId)}/${owner}`;

function parse(key: string | null): Entry | undefined {
  if (!key?.startsWith(prefix)) return undefined;
  const [userId, noteId, owner] = key.slice(prefix.length).split('/');
  if (!userId || !noteId || !owner) return undefined;
  return { key, userId: decodeURIComponent(userId), noteId: decodeURIComponent(noteId), tab: owner };
}

// localStorage throws where site data is blocked, and an edit then has only its save.
function attempt<T>(run: () => T): T | undefined {
  try {
    return run();
  } catch {
    return undefined;
  }
}

const readDraft = (key: string) => {
  const raw = attempt(() => localStorage.getItem(key));
  const draft = raw ? attempt(() => JSON.parse(raw) as Draft) : undefined;
  return draft ? { raw: raw!, draft } : undefined;
};

function entries(userId: string, noteId?: string): Entry[] {
  const keys = attempt(() => Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))) ?? [];
  return keys
    .map(parse)
    .filter((entry): entry is Entry => !!entry && entry.userId === userId && (noteId === undefined || entry.noteId === noteId));
}

export function writeDraft(userId: string, noteId: string, draft: Draft) {
  attempt(() => localStorage.setItem(keyOf(userId, noteId, tab), JSON.stringify({ ...draft, client })));
}

/** Forgets this tab's draft of a note once storage has its text, unless the editor has written a newer one. */
export function clearDraft(userId: string, noteId: string, editor: string, revision: number) {
  const key = keyOf(userId, noteId, tab);
  const draft = readDraft(key)?.draft;
  if (draft && draft.editor === editor && draft.revision <= revision) attempt(() => localStorage.removeItem(key));
}

/** Forgets every draft of a user's notes, in every tab. Signing out must call it, so they don't outlive the account here. */
export function clearDrafts(userId: string) {
  for (const entry of entries(userId)) attempt(() => localStorage.removeItem(entry.key));
}

async function restore(storage: Storage, entry: Entry): Promise<NoteTextSaved | undefined> {
  const found = readDraft(entry.key);
  if (!found) return undefined;
  const { raw, draft } = found;
  try {
    const saved = await storage.write('saveNoteText', entry.userId, entry.noteId, draft.text, {
      bases: draft.bases,
      mayCreate: draft.mayCreate,
    });
    // A draft of a deleted note is dropped with it, and one written over another edit is kept.
    if (saved.kind !== 'conflict' && attempt(() => localStorage.getItem(entry.key)) === raw) {
      attempt(() => localStorage.removeItem(entry.key));
    }
    return saved;
  } catch {
    return undefined;
  }
}

// The lock manager grants a tab's lock only once that tab has gone, and to one waiting tab at a time.
function afterTab(storage: Storage, owner: string, userId: string, noteId?: string) {
  return locks!.request(tabLock(owner), async () => {
    for (const entry of entries(userId, noteId)) if (entry.tab === owner) await restore(storage, entry);
  });
}

const watched = new Set<string>();

function watch(storage: Storage, owner: string, userId: string) {
  const key = `${owner}/${userId}`;
  if (!locks || watched.has(key)) return;
  watched.add(key);
  afterTab(storage, owner, userId).catch(() => watched.delete(key));
}

/**
 * Saves the drafts of a user's notes that closed tabs left, or of one note, with those this tab's earlier editors of it
 * left. A tab still open keeps its drafts, and they're saved here once it closes.
 */
export async function restoreDrafts(storage: Storage, userId: string, noteId?: string) {
  const found = entries(userId, noteId);
  const waits: Promise<unknown>[] = noteId === undefined ? [] : found.filter((entry) => entry.tab === tab).map((entry) => restore(storage, entry));
  const owners = new Map(found.filter((entry) => entry.tab !== tab).map((entry) => [entry.tab, readDraft(entry.key)?.draft.client]));
  if (locks && owners.size > 0) {
    const { held = [] } = await locks.query();
    for (const [owner, ownerClient] of owners) {
      const holder = held.find((lock) => lock.name === tabLock(owner));
      if (holder && (!ownerClient || !holder.clientId || holder.clientId === ownerClient)) watch(storage, owner, userId);
      else waits.push(afterTab(storage, owner, userId, noteId));
    }
  }
  await Promise.all(waits);
}

/** Saves the drafts closed tabs left for the signed-in user, and those of tabs that close later. */
export function RestoreDrafts() {
  const storage = useStorage();
  const userId = useAuth().user?.id;

  useEffect(() => {
    if (!userId) return;
    restoreDrafts(storage, userId).catch(() => undefined);
    const onStorage = ({ key, newValue }: StorageEvent) => {
      const entry = parse(key);
      if (entry && newValue && entry.userId === userId && entry.tab !== tab) watch(storage, entry.tab, userId);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [storage, userId]);

  return null;
}

/** Shows a saved note only once the drafts left for it are in storage, so it opens with them. */
export function AfterDrafts({ userId, noteId, children }: { userId: string; noteId: string; children: ReactNode }) {
  const storage = useStorage();
  const [restored, setRestored] = useState(false);

  useEffect(() => {
    let current = true;
    void restoreDrafts(storage, userId, noteId)
      .catch(() => undefined)
      .finally(() => current && setRestored(true));
    return () => {
      current = false;
    };
  }, [storage, userId, noteId]);

  return restored ? children : null;
}
