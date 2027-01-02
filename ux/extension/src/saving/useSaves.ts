import { useEffect, useState } from 'react';
import { SignedOut } from '../session/session';
import { draftOf, noteFromSelection, saveNotes } from './contentApi';
import type { Draft, PageSelection } from './draft';
import { endSave, updateSave, watchSaves, type PendingSave } from './pending';

const longestSelection = 8000;

/** Why a selection can't be made a note, which trying again won't change. */
export const problemWith = ({ selection }: PageSelection) =>
  selection === '' ? 'nothing' : selection.length > longestSelection ? 'too long' : undefined;

/** This window's pending saves, oldest first. */
export function usePendingSaves() {
  const [saves, setSaves] = useState<PendingSave[]>([]);
  useEffect(() => {
    let stop = () => {};
    let stopped = false;
    void chrome.windows.getCurrent().then(({ id }) => {
      if (!stopped) stop = watchSaves((all) => setSaves(all.filter(({ windowId }) => windowId === id)));
    });
    return () => {
      stopped = true;
      stop();
    };
  }, []);
  return saves;
}

const running = new Set<string>();

async function finish(save: PendingSave, account: string): Promise<Draft | undefined> {
  running.add(save.id);
  try {
    let { draft } = save;
    if (!save.account) await updateSave(save.id, { account });
    if (!draft) {
      draft = draftOf(save, await noteFromSelection(account, save.page));
      // Trying again then saves this note, rather than having the AI write another.
      await updateSave(save.id, { draft });
    }
    await saveNotes(account, [draft]);
    return draft;
  } catch (error) {
    // Someone whose session ended finds it again once they have signed in.
    if (!(error instanceof SignedOut)) await updateSave(save.id, { failed: true });
    return undefined;
  } finally {
    running.delete(save.id);
  }
}

type Saved = { account: string; askedAt: number; note: Draft };

/** Saves this window's selections for the account signed in, and holds the note last saved until it is closed. */
export function useSaves(account: string | undefined) {
  const pending = usePendingSaves().filter((save) => !save.account || save.account === account);
  const [last, setLast] = useState<Saved | null>(null);
  const isStopped = (save: PendingSave) => save.failed || problemWith(save.page) !== undefined;
  const saving = pending.filter((save) => !isStopped(save));
  const waiting = saving.map(({ id }) => id).join();

  useEffect(() => {
    if (account === undefined) return;
    for (const save of saving) {
      if (running.has(save.id)) continue;
      void finish(save, account).then(async (note) => {
        if (!note) return;
        const { askedAt } = save;
        setLast((shown) => (shown?.account === account && shown.askedAt > askedAt ? shown : { account, askedAt, note }));
        await endSave(save.id);
      });
    }
  }, [account, waiting]);

  return {
    saving,
    saved: last?.account === account ? last?.note : undefined,
    /** Shows a note saved elsewhere in the panel. */
    show: (note: Draft) => account !== undefined && setLast({ account, askedAt: Date.now(), note }),
    /** Shows a change to a saved note, if that note is still shown. */
    changed: (id: string, fields: Partial<Draft>) =>
      setLast((shown) => (shown?.note.id === id ? { ...shown, note: { ...shown.note, ...fields } } : shown)),
    close: () => setLast(null),
    stopped: pending.filter(isStopped),
  };
}
