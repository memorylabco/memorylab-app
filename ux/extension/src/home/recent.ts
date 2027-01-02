import { clozeOf, flashcardOf } from '@memorylab/core';
import { useEffect, useState } from 'react';
import type { Draft } from '../saving/draft';
import { currentAccount } from '../session/session';

export type RecentNote = { id: string; title: string; kind?: 'Flashcard' | 'Cloze' };
type Recent = { account: string; notes: RecentNote[] };

const most = 3;

const read = async () => (await chrome.storage.local.get<{ recent?: Recent }>(['recent'])).recent;

const change = (account: string, next: (notes: RecentNote[]) => RecentNote[]) =>
  navigator.locks.request('recent', async () => {
    // They can have signed out while a save was on its way.
    if ((await currentAccount()) !== account) return;
    const held = await read();
    await chrome.storage.local.set({ recent: { account, notes: next(held?.account === account ? held.notes : []).slice(0, most) } });
  });

function listed(note: Draft): RecentNote {
  const kind = flashcardOf(note) ? 'Flashcard' : clozeOf(note) ? 'Cloze' : undefined;
  return { id: note.id, title: note.title, ...(kind ? { kind } : {}) };
}

/** Puts a note just saved first in the account's list. */
export const remember = (account: string, note: Draft) => change(account, (notes) => [listed(note), ...notes.filter(({ id }) => id !== note.id)]);

/** Shows a note's change in the list, if it is there. */
export const updateRecent = (account: string, note: Draft) =>
  change(account, (notes) => notes.map((each) => (each.id === note.id ? listed(note) : each)));

export const forgetRecent = () => navigator.locks.request('recent', () => chrome.storage.local.remove(['recent']));

/** The notes the account last saved from the extension, newest first. */
export function useRecent(account: string): RecentNote[] {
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
