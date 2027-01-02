import type { Draft, PageSelection } from './draft';

/** A selection being saved, kept until its note is. `draft` is its note once the AI has written it. */
export type PendingSave = {
  id: string;
  windowId: number;
  createdAt: number;
  /** When it was last asked for, by the person's press or by Retry. */
  askedAt: number;
  /** The id of the account it is saved to. Without one, it goes to whoever signs in next. */
  account?: string;
  page: PageSelection;
  draft?: Draft;
  failed?: boolean;
};

// Chrome keeps this in memory, and forgets it as it closes.
const read = async () => (await chrome.storage.session.get<{ saves?: PendingSave[] }>(['saves'])).saves ?? [];

// The worker and each window's panel change it.
const change = (next: (saves: PendingSave[]) => PendingSave[]) =>
  navigator.locks.request('saves', async () => chrome.storage.session.set({ saves: next(await read()) }));

export const addSave = (save: PendingSave) => change((saves) => [...saves, save]);

export const updateSave = (id: string, fields: Partial<PendingSave>) =>
  change((saves) => saves.map((save) => (save.id === id ? { ...save, ...fields } : save)));

export const endSave = (id: string) => change((saves) => saves.filter((save) => save.id !== id));

export const forgetSaves = () => change(() => []);

/** Calls `listener` with every pending save, now and on each change. Returns how to stop. */
export function watchSaves(listener: (saves: PendingSave[]) => void) {
  const tell = () => void read().then(listener);
  const changed = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'session' && changes.saves) tell();
  };
  chrome.storage.onChanged.addListener(changed);
  tell();
  return () => chrome.storage.onChanged.removeListener(changed);
}
