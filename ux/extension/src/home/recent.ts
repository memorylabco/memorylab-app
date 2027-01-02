import { useEffect, useState } from 'react';
import type { Draft } from '../saving/draft';
import { listed, type ListedNote } from './NoteList';

type Recent = { account: string; notes: ListedNote[] };

const most = 3;

const read = async () => (await chrome.storage.local.get<{ recent?: Recent }>(['recent'])).recent;

/** Puts notes first in the account's list, or changes those it has where they are. */
export const remember = (account: string, saved: Draft[]) =>
  navigator.locks.request('recent', async () => {
    const held = await read();
    const notes = held?.account === account ? held.notes : [];
    const entries = new Map(saved.map((note) => [note.id, listed(note)]));
    const added = [...entries.values()].filter(({ id }) => !notes.some((each) => each.id === id));
    const next = [...added, ...notes.map((each) => entries.get(each.id) ?? each)];
    await chrome.storage.local.set({ recent: { account, notes: next.slice(0, most) } });
  });

export const forgetRecent = () => navigator.locks.request('recent', () => chrome.storage.local.remove(['recent']));

/** The notes the account last saved from the extension, newest first. */
export function useRecent(account: string): ListedNote[] {
  const [recent, setRecent] = useState<Recent>();
  useEffect(() => {
    const load = () => void read().then(setRecent);
    const changed = (changes: Record<string, unknown>, area: string) => {
      if (area === 'local' && changes.recent) load();
    };
    load();
    chrome.storage.onChanged.addListener(changed);
    return () => chrome.storage.onChanged.removeListener(changed);
  }, []);
  return recent?.account === account ? recent.notes : [];
}
