import { clozeOf, flashcardOf } from '@memorylab/core';
import { useEffect, useState } from 'react';
import type { Draft } from '../saving/draft';

export type RecentNote = { id: string; title: string; kind?: 'Flashcard' | 'Cloze' };
type Recent = { account: string; notes: RecentNote[] };

const most = 3;

const read = async () => (await chrome.storage.local.get<{ recent?: Recent }>(['recent'])).recent;

/** Puts a note first in the account's list, or changes it where it is. */
export const remember = (account: string, note: Draft) =>
  navigator.locks.request('recent', async () => {
    const held = await read();
    const notes = held?.account === account ? held.notes : [];
    const kind = flashcardOf(note) ? 'Flashcard' : clozeOf(note) ? 'Cloze' : undefined;
    const entry: RecentNote = { id: note.id, title: note.title, ...(kind ? { kind } : {}) };
    const next = notes.some(({ id }) => id === note.id) ? notes.map((each) => (each.id === note.id ? entry : each)) : [entry, ...notes];
    await chrome.storage.local.set({ recent: { account, notes: next.slice(0, most) } });
  });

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
