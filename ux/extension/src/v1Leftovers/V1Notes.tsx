import { useEffect, useRef, useState } from 'react';
import { Button } from 'webapp-v2/src/components/Button';
import { capitalised, counted, named } from 'webapp-v2/src/v1Leftovers/words';
import type { Account } from '../session/session';
import { leftFor, notesIn, watchGuestsNotes, type LeftNote } from './left';
import { moveV1Notes } from './move';
import { putOff } from './putOff';
import './V1Notes.css';

/** Tells someone signed out how many notes a guest left in 1.2.13, if any. */
export function KeepV1Notes() {
  const [{ notes, begunWith }, setLeft] = useState<{ notes: LeftNote[]; begunWith?: Account }>({ notes: [] });
  useEffect(() => {
    leftFor().then(
      ({ guests, begunWith }) => setLeft({ notes: notesIn(guests), begunWith }),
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
          You wrote {it} in the old version of this extension, without an account, so {its} only on this computer. Once you sign up or in, you can
          add {it} to your account.
        </p>
      )}
    </section>
  );
}

const titlesShown = 3;

type Offer = { notes: LeftNote[]; account: Account; isAskedFor: boolean; onAdd: () => void; onSignInElsewhere: () => void };

function OfferGuestsNotes({ notes, account, isAskedFor, onAdd, onSignInElsewhere }: Offer) {
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    // What the person pressed to ask for it is at the panel's other end, and gone.
    if (isAskedFor) card.current?.focus();
  }, []);
  const heading = `${capitalised(named(notes))} from the old Memory Lab`;
  const [it, they] = notes.length === 1 ? ['it', 'It’s'] : ['them', 'They’re'];
  const more = notes.length - titlesShown;
  return (
    <section ref={card} className="home-card v1-notes" aria-label={heading} tabIndex={-1}>
      <h1>{heading}</h1>
      <p>
        The old version of this extension kept {counted(notes)} written without an account. {they} only on this computer. Add {it} to{' '}
        {account.email ? <strong>{account.email}</strong> : 'the account you’re signed in with'}?
      </p>
      <ul className="v1-notes-titles">
        {notes.slice(0, titlesShown).map(({ title }, index) => (
          <li key={index}>{title}</li>
        ))}
        {more > 0 && <li className="v1-notes-more">and {more} more</li>}
      </ul>
      <div className="v1-notes-answers">
        <Button variant="primary" onClick={onAdd}>
          Add {counted(notes)}
        </Button>
        <Button onClick={() => void putOff(account)}>Not now</Button>
      </div>
      <button className="home-link" onClick={onSignInElsewhere}>
        Sign in with another account
      </button>
    </section>
  );
}

type Move = { step: 'moving' | 'failed' | 'moved'; notes: LeftNote[]; addsGuests: boolean };

type Props = {
  account: Account;
  /** The id of the account that said Not now, if that is known. */
  putOffBy: string | null | undefined;
  onSignInElsewhere: () => void;
};

/**
 * Moves what 1.2.13 left for `account` into it as it opens, and says how that went. Its guest's notes can be someone
 * else's, so it asks about those first.
 */
export function V1Notes({ account, putOffBy, onSignInElsewhere }: Props) {
  const [move, setMove] = useState<Move>({ step: 'moving', notes: [], addsGuests: false });
  const [offered, setOffered] = useState<LeftNote[]>([]);
  const wasPutOff = useRef(false);
  if (putOffBy === account.id) wasPutOff.current = true;

  const guestsNotes = async () => {
    const { guests, begunWith } = await leftFor(account.id);
    return { notes: notesIn(guests), isBegun: begunWith?.id === account.id };
  };

  const start = async (added: boolean, show = setMove, offer = setOffered) => {
    let left: Awaited<ReturnType<typeof guestsNotes>> = { notes: [], isBegun: false };
    try {
      left = await guestsNotes();
      const addsGuests = added || left.isBegun;
      // Which of the account's own hadn't synced isn't known yet.
      show({ step: 'moving', notes: addsGuests ? left.notes : [], addsGuests });
      const { moved, waiting } = await moveV1Notes(account, added);
      show({ step: 'moved', notes: moved, addsGuests });
      offer(waiting);
    } catch {
      // Another window can have begun to add them, or finished, while this one waited for it.
      const { notes, isBegun } = await guestsNotes().catch(() => left);
      const addsGuests = added || isBegun;
      show({ step: 'failed', notes: addsGuests ? notes : [], addsGuests });
      offer(addsGuests ? [] : notes);
    }
  };

  useEffect(() => {
    let closed = false;
    void start(
      false,
      (next) => !closed && setMove(next),
      (notes) => !closed && setOffered(notes),
    );
    const stopWatching = watchGuestsNotes(() => setOffered([]));
    return () => {
      closed = true;
      stopWatching();
    };
  }, [account.id]);

  return (
    <>
      <Moving move={move} onRetry={() => void start(move.addsGuests)} onDone={() => setMove({ ...move, notes: [] })} />
      {offered.length > 0 && putOffBy !== undefined && putOffBy !== account.id && (
        <OfferGuestsNotes
          notes={offered}
          account={account}
          isAskedFor={wasPutOff.current}
          onAdd={() => {
            setOffered([]);
            void start(true);
          }}
          onSignInElsewhere={onSignInElsewhere}
        />
      )}
    </>
  );
}

function Moving({ move: { step, notes }, onRetry, onDone }: { move: Move; onRetry: () => void; onDone: () => void }) {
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
        <Button variant="primary" onClick={onRetry}>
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
      <Button onClick={onDone}>Done</Button>
    </section>
  );
}
