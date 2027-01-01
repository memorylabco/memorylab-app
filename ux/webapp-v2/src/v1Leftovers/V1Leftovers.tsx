import type { ContentDocument } from '@memorylab/core';
import { useEffect, useState } from 'react';
import { Outlet } from 'react-router';

import { useAuth } from '../auth/AuthProvider';
import { AuthLayout, ErrorMessage } from '../auth/SignInParts';
import { Button } from '../components/Button';
import { useScreenTitle } from '../frame/screenTitle';
import { useStorage } from '../storage/StorageProvider';
import type { Leftover } from './leftovers';
import { announceV1Chosen, eraseV1Content, onV1Chosen, v1Content, within } from './v1Database';
import { capitalised, counted, named } from './words';
import './V1Leftovers.css';

type Step = { name: 'checking' } | { name: 'offering'; leftovers: ContentDocument[]; notes: Leftover[] } | { name: 'done' };

// What can't be deleted now is tried again the next time v2 opens.
const erase = (userId: string, leftovers: ContentDocument[]) => void eraseV1Content(userId, leftovers).catch(() => {});

/**
 * Offers the notes and pages v1 left in this browser that never reached the account, then deletes what v1 kept for its person. It
 * needs the account's copy to tell which those are, so it comes after the first sync.
 */
export function V1Leftovers() {
  const { user } = useAuth();
  return <V1LeftoversOf key={user?.id ?? ''} userId={user?.id ?? ''} />;
}

function V1LeftoversOf({ userId }: { userId: string }) {
  const storage = useStorage();
  const [step, setStep] = useState<Step>({ name: 'checking' });

  useEffect(() => {
    let stopped = false;
    let chosenElsewhere = false;
    const offer = async (): Promise<Step> => {
      const leftovers = await within(v1Content(userId));
      if (!leftovers) return { name: 'done' };
      const offered = leftovers.length > 0 ? await storage.read('v1Offer', userId, leftovers) : [];
      if (offered.length > 0) return { name: 'offering', leftovers, notes: offered };
      erase(userId, leftovers);
      return { name: 'done' };
    };
    // Where v1's database or the choice can't be read, the app opens and the database stays for the next open.
    offer().then(
      (next) => !stopped && setStep(chosenElsewhere ? { name: 'done' } : next),
      () => !stopped && setStep({ name: 'done' }),
    );
    const unsubscribe = onV1Chosen(userId, () => {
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
        announceV1Chosen(userId);
        erase(userId, step.leftovers);
        setStep({ name: 'done' });
      }}
    />
  );
}

function Offer({ notes: offered, keep }: { notes: Leftover[]; keep: (ids: string[]) => Promise<void> }) {
  const heading = `${capitalised(named(offered))} from the old Memory Lab`;
  useScreenTitle(heading);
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
          <h1>{heading}</h1>
          <p>
            This browser kept {counted(offered)} that never reached your account, written as a guest or while
            offline. Choose the ones to add.
          </p>
        </div>
        <ul aria-label={capitalised(named(offered))} className="ml-v1-leftovers-list">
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
                <span className="ml-v1-leftovers-deck">{note.kind === 'page' ? 'Page' : (note.deck ?? 'Ungrouped')}</span>
              </label>
            </li>
          ))}
        </ul>
        {failed && <ErrorMessage>Couldn’t add the {named(offered)}. Try again.</ErrorMessage>}
        <div className="ml-v1-leftovers-actions">
          <Button
            variant="primary"
            size="lg"
            disabled={busy || kept.size === 0}
            onClick={() => choose(offered.flatMap((note) => (kept.has(note.id) ? [note.id] : [])))}
          >
            Add {kept.size > 0 ? counted(offered.filter((note) => kept.has(note.id))) : `0 ${named(offered)}`}
          </Button>
          <Button variant="ghost" size="lg" disabled={busy} onClick={() => choose([])}>
            Don’t add them
          </Button>
        </div>
      </div>
    </AuthLayout>
  );
}
