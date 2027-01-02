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

async function finish(save: PendingSave): Promise<Draft | undefined> {
  running.add(save.id);
  try {
    let { draft } = save;
    if (!draft) {
      draft = draftOf(save, await noteFromSelection(save.page));
      // Trying again then saves this note, rather than having the AI write another.
      await updateSave(save.id, { draft });
    }
    await saveNotes([draft]);
    return draft;
  } catch (error) {
    // Someone whose session ended finds it again once they have signed in.
    if (!(error instanceof SignedOut)) await updateSave(save.id, { failed: true });
    return undefined;
  } finally {
    running.delete(save.id);
  }
}

/** Saves this window's selections while someone is signed in, and holds the note last saved until `close`. */
export function useSaves(signedIn: boolean) {
  const pending = usePendingSaves();
  const [saved, setSaved] = useState<Draft | null>(null);
  const isStopped = (save: PendingSave) => save.failed || problemWith(save.page) !== undefined;
  const saving = pending.filter((save) => !isStopped(save));

  // The next person to sign in mustn't see it.
  useEffect(() => setSaved(null), [signedIn]);
  useEffect(() => {
    if (!signedIn) return;
    for (const save of saving) {
      if (running.has(save.id)) continue;
      void finish(save).then(async (draft) => {
        if (!draft) return;
        setSaved((shown) => (shown && shown.createdAt > draft.createdAt ? shown : draft));
        await endSave(save.id);
      });
    }
  }, [signedIn, pending]);

  return { saving, saved, setSaved, stopped: pending.filter(isStopped) };
}
