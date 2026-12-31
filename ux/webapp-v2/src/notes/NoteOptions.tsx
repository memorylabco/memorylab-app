import { isRevising, type ContentDocument } from '@memorylab/core';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import { AlertDialog, AlertDialogClose } from '../components/AlertDialog';
import { Button } from '../components/Button';
import { Menu, MenuItem, MenuSeparator } from '../components/Menu';
import { useToast } from '../components/Toast';
import { noteTitle } from '../linkPicker/notes';
import { useStorage } from '../storage/StorageProvider';

/**
 * A saved note's ⋯ menu. It takes the note out of revision or puts it back, telling `onFailed` whether that failed,
 * and archives, restores or deletes it. Archiving or deleting it leaves for All notes, which saves an archived note's
 * last edits and drops a deleted note's.
 */
export function NoteOptions({
  userId,
  note,
  onFailed,
}: {
  userId: string;
  note: ContentDocument;
  onFailed: (failed: boolean) => void;
}) {
  const storage = useStorage();
  const navigate = useNavigate();
  const toast = useToast();
  const [deleting, setDeleting] = useState(false);
  const revising = isRevising(note);
  const archived = note.isArchived === true;
  const title = noteTitle(note);

  const change = () => {
    onFailed(false);
    storage.write(revising ? 'stopRevising' : 'resumeRevising', userId, note.id).catch(() => onFailed(true));
  };

  const archive = () =>
    storage.write('archiveNote', userId, note.id).then(
      () => {
        navigate('/notes');
        toast.show({
          title: 'Note archived.',
          action: {
            label: 'Undo',
            onClick: () =>
              void storage
                .write('unarchiveNotes', userId, [note.id])
                .catch(() => toast.show({ title: 'Memory Lab couldn’t bring the note back. Try again.' })),
          },
        });
      },
      () => toast.show({ title: 'Couldn’t archive the note. Try again.' }),
    );

  const restore = () =>
    storage.write('unarchiveNotes', userId, [note.id]).catch(() => toast.show({ title: 'Couldn’t restore the note. Try again.' }));

  const remove = () => {
    setDeleting(false);
    storage.write('deleteDocument', userId, note.id).then(
      () => {
        navigate('/notes');
        toast.show({ title: 'Note deleted.' });
      },
      () => toast.show({ title: 'Couldn’t delete the note. Try again.' }),
    );
  };

  return (
    <>
      <Menu
        trigger={
          <Button iconOnly aria-label="Note options">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <circle cx="5" cy="12" r="1.8" />
              <circle cx="12" cy="12" r="1.8" />
              <circle cx="19" cy="12" r="1.8" />
            </svg>
          </Button>
        }
      >
        <MenuItem onClick={change}>{revising ? 'Stop revising' : 'Resume revising'}</MenuItem>
        <MenuSeparator />
        <MenuItem onClick={() => void (archived ? restore() : archive())}>{archived ? 'Restore note' : 'Archive note'}</MenuItem>
        <MenuItem danger onClick={() => setDeleting(true)}>
          Delete note…
        </MenuItem>
      </Menu>
      <AlertDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete ${title}?`}
        description="It’s deleted on every device you sync, and can’t be brought back."
        actions={
          <>
            <AlertDialogClose>Cancel</AlertDialogClose>
            <Button variant="danger" size="lg" onClick={remove}>
              Delete note
            </Button>
          </>
        }
      />
    </>
  );
}

/** Says when a note is out of revision, or that taking it out or putting it back failed. */
export function RevisionState({ note, failed }: { note: ContentDocument; failed: boolean }) {
  const revising = isRevising(note);
  if (failed) {
    return (
      <p role="alert" className="note-revision-failed">
        {revising ? 'Couldn’t stop revising the note. Try again.' : 'Couldn’t put the note back in revision. Try again.'}
      </p>
    );
  }
  return revising ? null : <p className="note-revision-off">Not in revision</p>;
}
