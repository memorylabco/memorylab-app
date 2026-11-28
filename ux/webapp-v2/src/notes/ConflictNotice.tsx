import { Button } from '../components/Button';
import type { NoteText } from './noteText';
import './ConflictNotice.css';

/** Says the note was saved elsewhere over the text this editor started from, and lets the user pick a version. */
export function ConflictNotice({ other, onKeepMine, onTakeOther }: { other: NoteText; onKeepMine: () => void; onTakeOther: () => void }) {
  return (
    <div className="note-conflict">
      <p role="alert">This note was changed somewhere else while you were editing it. Your changes aren’t saved yet.</p>
      <div className="note-conflict-actions">
        <Button size="sm" variant="primary" onClick={onKeepMine}>
          Keep my version
        </Button>
        <Button size="sm" onClick={onTakeOther}>
          Use the other version
        </Button>
      </div>
      <details className="note-conflict-other">
        <summary>See the other version</summary>
        <div role="group" aria-label="The other version">
          <p className="note-conflict-title">{other.title}</p>
          <pre>{other.content}</pre>
        </div>
      </details>
    </div>
  );
}
