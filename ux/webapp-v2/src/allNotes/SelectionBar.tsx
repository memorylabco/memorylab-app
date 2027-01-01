import { useState } from 'react';

import { AlertDialog, AlertDialogClose } from '../components/AlertDialog';
import { Button } from '../components/Button';
import { ChevronDownIcon, CloseIcon } from '../components/icons';
import { Popover } from '../components/Popover';
import { useToast } from '../components/Toast';
import { plural } from '../home/homeData';
import { DeckChoices, deckChoices, TagChoices, type DeckChoice } from '../notes/details/choices';
import type { CallResult, ReadName } from '../storage/calls';
import { useStorage } from '../storage/StorageProvider';

export type Action = 'tag' | 'move' | 'archive' | 'delete';

export type Run = (action: Action, write: () => Promise<string[]>, done: (changed: string[]) => void) => Promise<void>;

type Read<N extends ReadName> = CallResult<N> | undefined;

type Props = {
  userId: string;
  /** The selected notes still listed. */
  ids: string[];
  decks: Read<'decks'>;
  topics: Read<'topics'>;
  knownTags: Read<'tags'>;
  /** False while the list may not be what the notes hold, so no action can start. */
  ready: boolean;
  busy: boolean;
  run: Run;
  onClear: () => void;
};

export const failures: Record<Action, string> = {
  tag: 'Memory Lab couldn’t tag those notes.',
  move: 'Memory Lab couldn’t move those notes.',
  archive: 'Memory Lab couldn’t archive those notes.',
  delete: 'Memory Lab couldn’t delete those notes.',
};

const notes = (count: number) => plural(count, 'note');

/** Add tag, Move to deck, Archive and Delete, each one write that changes every selected note or none. */
/**
 * Runs one action at a time, and keeps its outcome where it outlives the selection, which a write in any tab, or the
 * user, can clear before the action ends. `onDone` follows an action that changed the notes.
 */
export function useActions(onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<Action | null>(null);
  const run: Run = async (action, write, done) => {
    setBusy(true);
    setFailed(null);
    try {
      const changed = await write();
      onDone();
      done(changed);
    } catch {
      setFailed(action);
    } finally {
      setBusy(false);
    }
  };
  return { busy, failed, run };
}

export function SelectionBar({ userId, ids, decks, topics, knownTags, ready, busy, run: runAction, onClear }: Props) {
  const storage = useStorage();
  const toast = useToast();
  const [open, setOpen] = useState<'tag' | 'move' | 'delete' | null>(null);
  const disabled = busy || !ready;
  // The list can stop being what the notes hold while a picker or Delete is open.
  if (disabled && open !== null) setOpen(null);
  const run: Run = async (...args) => {
    setOpen(null);
    if (!disabled) await runAction(...args);
  };

  const tag = (typed: string) =>
    run(
      'tag',
      () => storage.write('tagNotes', userId, ids, typed),
      (changed) =>
        toast.show({
          title: changed.length > 0 ? `${notes(changed.length)} tagged #${typed.trim()}.` : `Every note selected has #${typed.trim()}.`,
        }),
    );

  const move = (deck: DeckChoice) =>
    run(
      'move',
      () => storage.write('moveNotes', userId, ids, deck.id),
      (changed) =>
        toast.show({
          title: deck.id === null ? `${notes(changed.length)} moved out of their decks.` : `${notes(changed.length)} moved to ${deck.title}.`,
        }),
    );

  const archive = () =>
    run(
      'archive',
      () => storage.write('archiveNotes', userId, ids),
      (changed) =>
        toast.show({
          title: `${notes(changed.length)} archived.`,
          action: {
            label: 'Undo',
            onClick: () =>
              void storage
                .write('unarchiveNotes', userId, changed)
                .catch(() => toast.show({ title: 'Memory Lab couldn’t bring those notes back. Try again.' })),
          },
        }),
    );

  const remove = () =>
    run(
      'delete',
      () => storage.write('deleteNotes', userId, ids),
      (changed) => toast.show({ title: `${notes(changed.length)} deleted.` }),
    );

  const popoverOpen = (which: 'tag' | 'move') => (next: boolean) => setOpen(next ? which : null);

  return (
    <div role="toolbar" aria-label="Selected notes" className="all-notes-bar">
      <span className="all-notes-bar-count">{ids.length === 1 ? '1 note selected' : `${ids.length} notes selected`}</span>
      <Popover
        open={open === 'move'}
        onOpenChange={popoverOpen('move')}
        title="Move to deck"
        align="start"
        trigger={
          <button type="button" className="all-notes-bar-button" data-kind="move" disabled={disabled || !decks || !topics}>
            Move to deck
            <ChevronDownIcon size={14} />
          </button>
        }
      >
        {decks && topics && <DeckChoices choices={deckChoices(decks, topics)} onChoose={move} />}
      </Popover>
      <Popover
        open={open === 'tag'}
        onOpenChange={popoverOpen('tag')}
        title="Add tag"
        align="start"
        trigger={
          <button type="button" className="all-notes-bar-button" disabled={disabled || !knownTags}>
            Add tag
          </button>
        }
      >
        {knownTags && <TagChoices knownTags={knownTags} onChoose={tag} />}
      </Popover>
      <button type="button" className="all-notes-bar-button" disabled={disabled} onClick={archive}>
        Archive
      </button>
      <AlertDialog
        open={open === 'delete'}
        onOpenChange={(next) => setOpen(next ? 'delete' : null)}
        trigger={
          <button type="button" className="all-notes-bar-button" data-kind="delete" disabled={disabled}>
            Delete
          </button>
        }
        title={`Delete ${notes(ids.length)}?`}
        description={`${ids.length === 1 ? 'It’s' : 'They’re'} deleted on every device you sync, and can’t be brought back.`}
        actions={
          <>
            <AlertDialogClose>Cancel</AlertDialogClose>
            <Button variant="danger" size="lg" onClick={remove}>
              Delete {notes(ids.length)}
            </Button>
          </>
        }
      />
      <button type="button" className="all-notes-bar-clear" aria-label="Clear selection" onClick={onClear}>
        <CloseIcon size={16} />
      </button>
    </div>
  );
}
