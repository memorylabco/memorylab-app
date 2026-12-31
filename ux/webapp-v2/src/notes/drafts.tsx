import { pageContentText } from '@memorylab/core';
import { useEffect, useState, type ReactNode } from 'react';

import { hasLeft } from '../account/left';
import { useAuth } from '../auth/AuthProvider';
import { useStorage } from '../storage/StorageProvider';
import type { Storage } from '../storage/storage';
import { sameText, type NoteText } from './noteText';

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
  /** Set for a page's draft, which saves as a page, and is created under `parentId` if it isn't stored yet. */
  page?: Page;
  /** The deck a new note is created in if it isn't stored yet. */
  deckId?: string;
};

export type Page = { parentId: string | null };

/** Saves an editor's text over one of `bases`, as a page's or as a note's. */
export function saveText(
  storage: Storage,
  userId: string,
  id: string,
  text: NoteText,
  { bases, mayCreate, page, deckId }: { bases: NoteText[]; mayCreate: boolean; page?: Page; deckId?: string },
) {
  return page
    ? storage.write('savePageText', userId, id, text, { bases, mayCreate, parentId: page.parentId })
    : storage.write('saveNoteText', userId, id, text, { bases, mayCreate, ...(deckId ? { deckId } : {}) });
}

type Entry = { key: string; userId: string; noteId: string; tab: string };

const prefix = 'memorylab-draft/';
export { prefix as draftPrefix };
export const tab = crypto.randomUUID();
const tabLock = (id: string) => `memorylab-tab/${id}`;
export const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;

/** The lock manager's id for this page, once known. */
export let client: string | undefined;

// Held for the page's life, so another tab can tell this one's drafts were left behind. A tab restoring them holds
// it too, so only the page's own client holding it means the page is open.
void locks?.request(tabLock(tab), () => {
  void locks.query().then(({ held = [] }) => {
    client = held.find((lock) => lock.name === tabLock(tab))?.clientId;
  });
  return new Promise<void>(() => {});
});

/** Whether the page that wrote a draft is open, given the locks held: another tab restoring its drafts holds its lock too. */
export function isOpen(held: LockInfo[], owner: string, ownerClient: string | undefined) {
  const holder = held.find((lock) => lock.name === tabLock(owner));
  return holder !== undefined && (!ownerClient || !holder.clientId || holder.clientId === ownerClient);
}

const keyOf = (userId: string, noteId: string, owner: string) =>
  `${prefix}${encodeURIComponent(userId)}/${encodeURIComponent(noteId)}/${owner}`;

function parse(key: string | null): Entry | undefined {
  if (!key?.startsWith(prefix)) return undefined;
  const [userId, noteId, owner] = key.slice(prefix.length).split('/');
  if (!userId || !noteId || !owner) return undefined;
  return { key, userId: decodeURIComponent(userId), noteId: decodeURIComponent(noteId), tab: owner };
}

// localStorage throws where site data is blocked, and an edit then has only its save.
export function attempt<T>(run: () => T): T | undefined {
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

/** Returns whether the draft was kept. */
export function writeDraft(userId: string, noteId: string, draft: Draft): boolean {
  if (hasLeft(userId)) return false;
  return attempt(() => {
    localStorage.setItem(keyOf(userId, noteId, tab), JSON.stringify({ ...draft, client }));
    return true;
  }) ?? false;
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

/** A draft whose note was changed elsewhere after it was written, which the note's editor takes up. */
export type AdoptedDraft = { key: string; draft: Draft; stored: NoteText };

async function restore(storage: Storage, entry: Entry): Promise<AdoptedDraft | undefined> {
  const found = readDraft(entry.key);
  if (!found) return undefined;
  const { raw, draft } = found;
  try {
    const saved = await saveText(storage, entry.userId, entry.noteId, draft.text, draft);
    // A draft of a deleted note is dropped with it, and one that would write over another edit waits for its editor.
    if (saved.kind === 'conflict') return { key: entry.key, draft, stored: saved.stored };
    if (attempt(() => localStorage.getItem(entry.key)) === raw) attempt(() => localStorage.removeItem(entry.key));
    return undefined;
  } catch {
    return undefined;
  }
}

/** Forgets a draft an editor has taken up as its own, unless it is this tab's, which that editor now writes. */
export function dropDraft(key: string) {
  if (parse(key)?.tab !== tab) attempt(() => localStorage.removeItem(key));
}

/**
 * Forgets a taken-up draft whatever tab left it, once the editor that took it up has saved its text or dropped it,
 * unless a newer editor has since written there.
 */
export function forgetDraft({ key, draft }: AdoptedDraft) {
  const current = readDraft(key)?.draft;
  if (current?.editor === draft.editor && current.revision === draft.revision) attempt(() => localStorage.removeItem(key));
}

// The lock manager grants a tab's lock only once that tab has gone, and to one waiting tab at a time.
function afterTab(storage: Storage, owner: string, userId: string, noteId?: string) {
  return locks!.request(tabLock(owner), async () => {
    const adopted: (AdoptedDraft | undefined)[] = [];
    for (const entry of entries(userId, noteId)) if (entry.tab === owner) adopted.push(await restore(storage, entry));
    return adopted;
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
 * left. A tab still open keeps its drafts, and they're saved here once it closes. Returns a draft that would have
 * written over another edit to the note.
 */
export async function restoreDrafts(storage: Storage, userId: string, noteId?: string): Promise<AdoptedDraft | undefined> {
  const found = entries(userId, noteId);
  const waits: Promise<AdoptedDraft | undefined | (AdoptedDraft | undefined)[]>[] =
    noteId === undefined ? [] : found.filter((entry) => entry.tab === tab).map((entry) => restore(storage, entry));
  const owners = new Map(found.filter((entry) => entry.tab !== tab).map((entry) => [entry.tab, readDraft(entry.key)?.draft.client]));
  if (locks && owners.size > 0) {
    const { held = [] } = await locks.query();
    for (const [owner, ownerClient] of owners) {
      if (isOpen(held, owner, ownerClient)) watch(storage, owner, userId);
      else waits.push(afterTab(storage, owner, userId, noteId));
    }
  }
  return (await Promise.all(waits)).flat().find((adopted) => adopted !== undefined);
}

/** Tells, by the locks held now, whether another tab that wrote something is open, which alone can then save it. */
export async function openElsewhere(): Promise<(owner: string, ownerClient: string | undefined) => boolean> {
  const { held = [] } = (await locks?.query()) ?? {};
  return (owner, ownerClient) => owner !== tab && isOpen(held, owner, ownerClient);
}

/** Each tab's drafts of a user's notes and pages whose text isn't stored, even once every one that can be saved is. */
export async function unsavedDrafts(storage: Storage, userId: string): Promise<{ id: string; draft: Draft; elsewhere: boolean }[]> {
  const own = entries(userId).filter((entry) => entry.tab === tab);
  await Promise.all([restoreDrafts(storage, userId).catch(() => undefined), ...own.map((entry) => restore(storage, entry))]);
  const isElsewhere = await openElsewhere();
  const left = await Promise.all(
    entries(userId).map(async ({ key, noteId: id, tab: owner }) => {
      const draft = readDraft(key)?.draft;
      if (!draft) return [];
      // A tab still open can have saved its draft without having heard so.
      const stored = await storage.read('getDocument', userId, id).catch(() => undefined);
      const content = draft.page ? pageContentText(stored?.content) : stored?.content;
      if (stored && sameText({ title: textOf(stored.title), content: textOf(content) }, draft.text)) return [];
      return [{ id, draft, elsewhere: isElsewhere(owner, draft.client) }];
    }),
  );
  return left.flat();
}

const textOf = (value: unknown) => (typeof value === 'string' ? value : '');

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

/**
 * Shows a saved note only once the drafts left for it are in storage, so it opens with them, or with a draft that would
 * have written over another edit.
 */
export function AfterDrafts({
  userId,
  noteId,
  children,
}: {
  userId: string;
  noteId: string;
  children: (adopted: AdoptedDraft | undefined) => ReactNode;
}) {
  const storage = useStorage();
  const [restored, setRestored] = useState<{ adopted: AdoptedDraft | undefined }>();

  useEffect(() => {
    let current = true;
    restoreDrafts(storage, userId, noteId)
      .catch(() => undefined)
      .then((adopted) => current && setRestored({ adopted }));
    return () => {
      current = false;
    };
  }, [storage, userId, noteId]);

  return restored ? children(restored.adopted) : null;
}
