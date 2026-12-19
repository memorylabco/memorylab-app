import { isRevising, type ContentDocument } from '@memorylab/core';
import { useState } from 'react';

import { Button } from '../components/Button';
import { Menu, MenuItem } from '../components/Menu';
import { useStorage } from '../storage/StorageProvider';

/** A saved note's ⋯ menu, which takes the note out of revision or puts it back. */
export function NoteOptions({ userId, note }: { userId: string; note: ContentDocument }) {
  const storage = useStorage();
  const [failed, setFailed] = useState(false);
  const revising = isRevising(note);

  const change = () => {
    setFailed(false);
    storage.write(revising ? 'stopRevising' : 'resumeRevising', userId, note.id).catch(() => setFailed(true));
  };

  return (
    <>
      {!revising && <span className="note-revision-off">Not in revision</span>}
      {failed && (
        <span role="alert" className="note-revision-failed">
          {revising ? 'Couldn’t stop revising the note. Try again.' : 'Couldn’t put the note back in revision. Try again.'}
        </span>
      )}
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
    </>
  );
}
