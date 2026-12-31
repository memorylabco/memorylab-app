import type { ReactNode } from 'react';

import { Button } from '../components/Button';

/** Says the open note or page is archived, offering to restore it. */
export function ArchivedNotice({ children, onRestore }: { children: ReactNode; onRestore: () => void }) {
  return (
    <div className="note-archived">
      <p>{children}</p>
      <Button size="sm" onClick={onRestore}>
        Restore
      </Button>
    </div>
  );
}
