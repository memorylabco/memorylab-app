import { useEffect, useState } from 'react';
import { Button } from 'webapp-v2/src/components/Button';
import { counted } from 'webapp-v2/src/v1Leftovers/words';
import type { Account } from '../session/session';
import { leftFor, notesIn, type Kind } from './left';
import { moveV1Notes } from './move';
import './V1Notes.css';

/** Tells someone signed out how many notes a guest left in 1.2.13, if any. */
export function KeepV1Notes() {
  const [{ notes, begunWith }, setLeft] = useState<{ notes: Kind[]; begunWith?: Account }>({ notes: [] });
  useEffect(() => {
    leftFor().then(
      ({ documents, begunWith }) => setLeft({ notes: notesIn(documents), begunWith }),
      () => {},
    );
  }, []);
  if (notes.length === 0) return null;
  const [it, its] = notes.length === 1 ? ['it', 'it’s'] : ['them', 'they’re'];
  return (
    <section className="home-card v1-notes">
      <h1>Sign in to keep your {counted(notes)}</h1>
      {begunWith ? (
        <p>
          You wrote {it} in the old version of this extension, without an account. Memory Lab started saving {it} to{' '}
          {begunWith.email ?? 'the account you signed in with'}. Sign in with that account to finish.
        </p>
      ) : (
        <p>
          You wrote {it} in the old version of this extension, without an account, so {its} only on this computer. Once you sign up or in, {its}{' '}
          saved to your account.
        </p>
      )}
    </section>
  );
}

type Move = { step: 'moving' | 'failed' | 'moved'; notes: Kind[] };

/** Moves what 1.2.13 left into `account` as it opens, and says how that went. */
export function V1Notes({ account }: { account: Account }) {
  const [move, setMove] = useState<Move>({ step: 'moving', notes: [] });

  const start = async (show: (move: Move) => void) => {
    let notes: Kind[] = [];
    try {
      const { documents } = await leftFor(account.id);
      // Which of the account's own hadn't synced isn't known yet.
      notes = notesIn(documents.filter(({ userId }) => userId !== account.id));
      show({ step: 'moving', notes });
      const { own, anothers } = await moveV1Notes(account);
      show({ step: 'moved', notes: anothers ? own : [...notes, ...own] });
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
  }, [account.id]);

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
