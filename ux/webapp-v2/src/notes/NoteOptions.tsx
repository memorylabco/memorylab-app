import { isRevising, type ContentDocument } from '@memorylab/core';

import { Button } from '../components/Button';
import { Menu, MenuItem } from '../components/Menu';
import { useStorage } from '../storage/StorageProvider';

/** A saved note's ⋯ menu, which takes the note out of revision or puts it back, telling `onFailed` whether that failed. */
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
  const revising = isRevising(note);

  const change = () => {
    onFailed(false);
    storage.write(revising ? 'stopRevising' : 'resumeRevising', userId, note.id).catch(() => onFailed(true));
  };

  return (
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
    </Menu>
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
