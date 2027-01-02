import { useEffect, useState } from 'react';
import type { Account } from '../session/session';

/** Notes that `account` doesn't want the guest's notes now. */
export const putOff = (account: Account) => chrome.storage.local.set({ v1NotesPutOffBy: account.id });

/** Has the panel ask about the guest's notes again. */
export const askAgain = () => chrome.storage.local.remove(['v1NotesPutOffBy']);

/** The id of the account that said Not now to the guest's notes, null for none, and undefined until that is known. */
export function usePutOffBy() {
  const [by, setBy] = useState<string | null>();
  useEffect(() => {
    const tell = () => void chrome.storage.local.get<{ v1NotesPutOffBy?: string }>(['v1NotesPutOffBy']).then((stored) => setBy(stored.v1NotesPutOffBy ?? null));
    const changed = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && changes.v1NotesPutOffBy) tell();
    };
    chrome.storage.onChanged.addListener(changed);
    tell();
    return () => chrome.storage.onChanged.removeListener(changed);
  }, []);
  return by;
}
