import { useEffect, useState } from 'react';
import { Button } from 'webapp-v2/src/components/Button';
import { counted } from 'webapp-v2/src/v1Leftovers/words';
import { leftFor, notesIn, type Kind } from './left';
import { moveV1Notes } from './move';
import './V1Notes.css';

/** Tells someone signed out how many notes a guest left in 1.2.13, if any. */
export function KeepV1Notes() {
  const [notes, setNotes] = useState<Kind[]>([]);
  useEffect(() => {
    leftFor().then(
      ({ documents }) => setNotes(notesIn(documents)),
      () => {},
    );
  }, []);
  if (notes.length === 0) return null;
  return (
    <section className="home-card v1-notes">
      <h1>Sign in to keep your {counted(notes)}</h1>
      <p>
        You wrote {notes.length === 1 ? 'it' : 'them'} in the old version of this extension, without an account, so{' '}
        {notes.length === 1 ? 'it’s' : 'they’re'} only on this computer. Once you sign up or in, {notes.length === 1 ? 'it’s' : 'they’re'} saved to
        your account.
      </p>
    </section>
  );
}

type Move = { step: 'moving' | 'failed' | 'moved'; notes: Kind[] };

/** Moves what 1.2.13 left into `account` as it opens, and says how that went. */
export function V1Notes({ account }: { account: string }) {
  const [move, setMove] = useState<Move>({ step: 'moving', notes: [] });

  const start = async (show: (move: Move) => void) => {
    let notes: Kind[] = [];
    try {
      const { documents } = await leftFor(account);
      // Which of the account's own hadn't synced isn't known yet.
      notes = notesIn(documents.filter(({ userId }) => userId !== account));
      show({ step: 'moving', notes });
      show({ step: 'moved', notes: [...notes, ...(await moveV1Notes(account))] });
    } catch {
      show({ step: 'failed', notes });
    }
  };

  useEffect(() => {
    let closed = false;
    void start((next) => !closed && setMove(next));
    return () => {
      closed = true;
    };
  }, [account]);

  const { step, notes } = move;
  if (step === 'failed') {
    return (
      <section className="home-card v1-notes">
        <h1>
          {notes.length === 0
            ? 'Some of your edits may not be in your account yet'
            : notes.length === 1
              ? `Your ${notes[0]!.kind} isn’t in your account yet`
              : `Your ${counted(notes)} aren’t all in your account yet`}
        </h1>
        <p role="alert">Memory Lab couldn’t save what the old version of this extension kept. It’s still on this computer.</p>
        <Button variant="primary" onClick={() => void start(setMove)}>
          Retry
        </Button>
      </section>
    );
  }
  if (notes.length === 0) return null;
  const these = notes.length === 1 ? notes[0]!.kind : counted(notes);
  if (step === 'moving') {
    return (
      <p className="v1-notes-moving" role="status">
        Saving your {these} to your account…
      </p>
    );
  }
  return (
    <section className="home-card v1-notes">
      <div role="status">
        <h1>
          Your {these} {notes.length === 1 ? 'is' : 'are'} saved
        </h1>
      </div>
      <p>The old version of this extension kept {notes.length === 1 ? 'it' : 'them'} on this computer. Now {notes.length === 1 ? 'it’s' : 'they’re'} in your account.</p>
      <Button onClick={() => setMove({ step: 'moved', notes: [] })}>Done</Button>
    </section>
  );
}
