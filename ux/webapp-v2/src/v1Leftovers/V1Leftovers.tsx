import type { ContentDocument } from '@memorylab/core';
import { useEffect, useState } from 'react';
import { Outlet } from 'react-router';

import { useAuth } from '../auth/AuthProvider';
import { AuthLayout, ErrorMessage } from '../auth/SignInParts';
import { Button } from '../components/Button';
import { useScreenTitle } from '../frame/screenTitle';
import { useStorage } from '../storage/StorageProvider';
import type { LeftoverNote } from './leftovers';
import { announceV1Chosen, deleteV1Content, onV1Chosen, v1Content } from './v1Database';
import './V1Leftovers.css';

type Step = { name: 'checking' } | { name: 'offering'; leftovers: ContentDocument[]; notes: LeftoverNote[] } | { name: 'done' };

const notes = (count: number) => `${count} ${count === 1 ? 'note' : 'notes'}`;

/**
 * Offers the notes v1 left in this browser that never reached the account, then deletes v1's database. It needs the
 * account's copy to tell which those are, so it comes after the first sync.
 */
export function V1Leftovers() {
  const { user } = useAuth();
  return <V1LeftoversOf key={user?.id ?? ''} userId={user?.id ?? ''} />;
}

// Reading v1's database waits behind a deletion still under way.
const readWithinMs = 5_000;

function within<T>(work: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((resolve) => (timer = setTimeout(() => resolve(undefined), ms)));
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

function V1LeftoversOf({ userId }: { userId: string }) {
  const storage = useStorage();
  const [step, setStep] = useState<Step>({ name: 'checking' });

  useEffect(() => {
    let stopped = false;
    let chosenElsewhere = false;
    const offer = async (): Promise<Step> => {
      if (await storage.read('v1LeftoversChosen')) {
        void deleteV1Content();
        return { name: 'done' };
      }
      const leftovers = await within(v1Content(userId), readWithinMs);
      if (!leftovers) return { name: 'done' };
      const offered = leftovers.length > 0 ? await storage.read('v1Offer', userId, leftovers) : [];
      if (offered.length > 0) return { name: 'offering', leftovers, notes: offered };
      await storage.write('chooseV1Leftovers', userId, [], []);
      void deleteV1Content();
      return { name: 'done' };
    };
    // Where v1's database or the choice can't be read, the app opens and the database stays for the next open.
    offer().then(
      (next) => !stopped && setStep(chosenElsewhere ? { name: 'done' } : next),
      () => !stopped && setStep({ name: 'done' }),
    );
    const unsubscribe = onV1Chosen(() => {
      chosenElsewhere = true;
      if (!stopped) setStep({ name: 'done' });
    });
    return () => {
      stopped = true;
      unsubscribe();
    };
  }, [storage, userId]);

  if (step.name === 'checking') return null;
  if (step.name === 'done') return <Outlet />;
  return (
    <Offer
      notes={step.notes}
      keep={async (ids) => {
        await storage.write('chooseV1Leftovers', userId, step.leftovers, ids);
        announceV1Chosen();
        void deleteV1Content();
        setStep({ name: 'done' });
      }}
    />
  );
}

function Offer({ notes: offered, keep }: { notes: LeftoverNote[]; keep: (ids: string[]) => Promise<void> }) {
  useScreenTitle('Notes from the old Memory Lab');
  const [kept, setKept] = useState(() => new Set(offered.map((note) => note.id)));
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const choose = async (ids: string[]) => {
    setBusy(true);
    setFailed(false);
    try {
      await keep(ids);
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };

  const toggle = (id: string, on: boolean) =>
    setKept((before) => {
      const after = new Set(before);
      if (on) after.add(id);
      else after.delete(id);
      return after;
    });

  return (
    <AuthLayout footer={false}>
      <div className="ml-v1-leftovers">
        <div className="ml-signin-heading">
          <h1>Notes from the old Memory Lab</h1>
          <p>
            This browser kept {notes(offered.length)} that never reached your account, written as a guest or while
            offline. Choose the ones to add.
          </p>
        </div>
        <ul aria-label="Notes" className="ml-v1-leftovers-list">
          {offered.map((note) => (
            <li key={note.id} aria-label={note.title} className="ml-v1-leftovers-note">
              <label>
                <input
                  type="checkbox"
                  aria-label={note.title}
                  checked={kept.has(note.id)}
                  disabled={busy}
                  onChange={(event) => toggle(note.id, event.target.checked)}
                />
                <span className="ml-v1-leftovers-title">{note.title}</span>
                <span className="ml-v1-leftovers-deck">{note.deck ?? 'Ungrouped'}</span>
              </label>
            </li>
          ))}
        </ul>
        {failed && <ErrorMessage>Couldn’t add the notes. Try again.</ErrorMessage>}
        <div className="ml-v1-leftovers-actions">
          <Button
            variant="primary"
            size="lg"
            disabled={busy || kept.size === 0}
            onClick={() => choose(offered.flatMap((note) => (kept.has(note.id) ? [note.id] : [])))}
          >
            Add {notes(kept.size)}
          </Button>
          <Button variant="ghost" size="lg" disabled={busy} onClick={() => choose([])}>
            Don’t add them
          </Button>
        </div>
      </div>
    </AuthLayout>
  );
}
