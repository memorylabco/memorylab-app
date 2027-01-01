import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';

import type { Held } from '../account/account';
import type { Unsaved } from '../account/unsaved';
import { useAccount } from '../account/useAccount';
import { AlertDialog, AlertDialogClose } from '../components/AlertDialog';
import { Button } from '../components/Button';
import { useToast } from '../components/Toast';
import { useOnline } from '../frame/frameData';
import { openAgain } from '../frame/screenLocation';
import { useQuery, useStorage } from '../storage/StorageProvider';
import { discardV1Left, v1LeftBeforeOffer, type V1Left } from '../v1Leftovers/beforeOffer';
import { counted } from '../v1Leftovers/words';
import './StorageScreens.css';

type Step = { name: 'v1'; left: V1Left } | { name: 'ask' | 'waiting'; count: number } | { name: 'unsaved'; unsaved: Unsaved[]; unsent: number };

const edits = (count: number) => `${count} ${count === 1 ? 'edit' : 'edits'}`;
const couldntSignOut = 'Couldn’t sign out. Try again.';

/**
 * Signs out at once when nothing would be lost. Otherwise it warns first, naming what isn't saved with a way to each,
 * or offering to send the edits that haven't reached the server. Either way the user can sign out anyway.
 * `gettingNotes` is for the first sync's screen, before the notes v1 left in this browser are offered: it asks about
 * those first, and is drawn as a link.
 */
export function SignOutButton({ gettingNotes = false }: { gettingNotes?: boolean }) {
  const deletes = gettingNotes ? 'the notes downloaded so far' : 'this browser’s copy of your notes';
  const storage = useStorage();
  const account = useAccount();
  const online = useOnline();
  const toast = useToast();
  const [step, setStep] = useState<Step>();
  const [busy, setBusy] = useState(false);
  const waiting = useRef<AbortController>(undefined);
  const live = account.unsent ?? 0;

  useEffect(() => () => waiting.current?.abort(), []);

  const failed = () => toast.show({ title: couldntSignOut });

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
    } catch {
      failed();
    } finally {
      setBusy(false);
    }
  };

  const start = () =>
    run(async () => {
      const left = gettingNotes && account.user ? await v1LeftBeforeOffer(storage, account.user.id) : null;
      if (left) setStep({ name: 'v1', left });
      else show(await account.signOutIfSent());
    });

  const discardThenSignOut = (left: V1Left) =>
    run(async () => {
      await discardV1Left(storage, account.user!.id, left);
      setStep(undefined);
      show(await account.signOutIfSent());
    });

  const show = (held: Held | null) => {
    if (held) setStep(held.unsaved.length > 0 ? { name: 'unsaved', ...held } : { name: 'ask', count: held.unsent });
  };

  const sendThenSignOut = (count: number) => {
    const controller = new AbortController();
    waiting.current = controller;
    setStep({ name: 'waiting', count });
    account.sendThenSignOut(controller.signal).then(show, () => {
      if (controller.signal.aborted) return;
      failed();
      setStep({ name: 'ask', count });
    });
  };

  const stopWaiting = () => {
    waiting.current?.abort();
    waiting.current = undefined;
  };

  const close = (open: boolean) => {
    if (open) return;
    stopWaiting();
    setStep(undefined);
  };

  const trigger =
    gettingNotes ? (
      <button type="button" className="ml-storage-link" disabled={busy} onClick={start}>
        Sign out
      </button>
    ) : (
      <Button disabled={busy} onClick={start}>
        Sign out
      </Button>
    );

  return (
    <>
      {trigger}
      {step?.name === 'v1' && <OnlyHere left={step.left} busy={busy} onClose={close} onDiscard={() => discardThenSignOut(step.left)} />}
      {step?.name === 'ask' && (
        <Ask deletes={deletes} count={live > 0 ? live : step.count} online={online} busy={busy} onClose={close} onAnyway={() => run(account.signOut)} onSend={sendThenSignOut} />
      )}
      {step?.name === 'unsaved' && (
        <NotSaved unsaved={step.unsaved} unsent={step.unsent} busy={busy} onClose={close} onAnyway={() => run(account.signOut)} />
      )}
      {step?.name === 'waiting' && (
        <Waiting
          userId={account.user?.id ?? ''}
          start={step.count}
          online={online}
          onClose={close}
          onStay={() => {
            stopWaiting();
            setStep({ name: 'ask', count: step.count });
          }}
        />
      )}
    </>
  );
}

/** What the question about the notes v1 left says, and its button that signs out. */
function leftWords(left: V1Left): [title: string, description: string, signOut: string] {
  if (left === 'unread') {
    return [
      'Notes from the old Memory Lab can’t be read',
      'Some may be only in this browser. If you sign out now they stay in this browser, and Memory Lab looks for them again when you next sign in here.',
      'Leave them and sign out',
    ];
  }
  const { sure, more, what } = left;
  const them = sure.length === 1 && !more ? 'it' : 'them';
  const discard = `Delete ${them} and sign out`;
  const only = `${counted(sure)} ${sure.length === 1 ? 'is' : 'are'} only in this browser`;
  if (more) {
    const others = sure.length === 0 ? `${what} here, and which ones your account lacks` : 'them here with others, and whether your account has the others';
    return [
      sure.length === 0 ? `Some ${what} may be only in this browser` : `At least ${only}`,
      `The old Memory Lab left ${others} isn’t known until all your notes have arrived. Stay to choose which to add then, or delete them all from this browser and sign out.`,
      discard,
    ];
  }
  if (sure.length === 0) {
    return [
      `Your ${what} from the old Memory Lab are still in this browser`,
      'There’s nothing in them to add to your account. Stay and finish, or delete them from this browser and sign out.',
      discard,
    ];
  }
  return [
    only,
    `The old Memory Lab left ${them} here, and your account doesn’t have ${them}. Stay to add ${them} once your notes have arrived, or delete ${them} and sign out.`,
    discard,
  ];
}

/** Asks about the notes v1 left in this browser, which can't be offered until the first sync is over. */
function OnlyHere({ left, busy, onClose, onDiscard }: { left: V1Left; busy: boolean; onClose: (open: boolean) => void; onDiscard: () => void }) {
  const [title, description, discard] = leftWords(left);
  return (
    <AlertDialog
      open
      wide
      onOpenChange={onClose}
      title={title}
      description={description}
      actions={
        <>
          <Button size="lg" variant={left === 'unread' ? 'secondary' : 'danger-outline'} disabled={busy} onClick={onDiscard}>
            {discard}
          </Button>
          <AlertDialogClose variant="accent">Stay and finish</AlertDialogClose>
        </>
      }
    />
  );
}

const kinds: Record<Unsaved['kind'], (count: number) => string> = {
  note: (count) => (count === 1 ? 'Your changes to the note' : `${count} versions of the note`),
  page: (count) => (count === 1 ? 'Your changes to the page' : `${count} versions of the page`),
  flashcard: (count) => (count === 1 ? 'A flashcard' : `${count} flashcards`),
  cloze: (count) => (count === 1 ? 'A cloze card' : `${count} cloze cards`),
  drafts: (count) => `${count} draft ${count === 1 ? 'note' : 'notes'}`,
  'study-ai': () => 'What you typed or asked there',
};

/** A note is opened again to take up what a closed tab left of it, unless its editor here holds the text itself. */
const stateFor = (work: Unsaved) => (work.kind === 'study-ai' || work.onScreen ? undefined : openAgain);

const isElsewhere = (work: Unsaved) => work.kind !== 'study-ai' && work.elsewhere;

function howToKeep(unsaved: Unsaved[], count: number) {
  const them = count === 1 ? 'it' : 'them';
  const start = `Signing out deletes ${them}. To keep ${them},`;
  if (unsaved.every((work) => work.kind === 'study-ai')) return `${start} go back to Study AI.`;
  if (unsaved.every(isElsewhere)) return `${start} save ${them} in the tab ${count === 1 ? 'it’s' : 'they’re'} open in.`;
  const open = unsaved.length === 1 ? `${start} open ${them} and save ${them}.` : `${start} open each one and save it.`;
  return unsaved.some(isElsewhere) ? `${open} What’s in another tab can only be saved there.` : open;
}

/** Names what only the user can save, each with a link to where they can, unless that is another tab. */
function NotSaved({
  unsaved,
  unsent,
  busy,
  onClose,
  onAnyway,
}: {
  unsaved: Unsaved[];
  unsent: number;
  busy: boolean;
  onClose: (open: boolean) => void;
  onAnyway: () => void;
}) {
  const navigate = useNavigate();
  const count = unsaved.reduce((sum, work) => sum + work.count, 0);
  const [first] = unsaved;
  const only = unsaved.length === 1 && first?.kind !== 'study-ai' && !first?.elsewhere ? first : undefined;
  return (
    <AlertDialog
      open
      wide
      onOpenChange={onClose}
      title={count === 1 ? '1 thing you wrote isn’t saved' : `${count} things you wrote aren’t saved`}
      description={
        unsent > 0
          ? `${howToKeep(unsaved, count)} ${edits(unsent)} ${unsent === 1 ? 'hasn’t' : 'haven’t'} reached your account yet either.`
          : howToKeep(unsaved, count)
      }
      actions={
        <>
          <AlertDialogClose>Cancel</AlertDialogClose>
          <Button size="lg" variant="danger-outline" disabled={busy} onClick={onAnyway}>
            Sign out anyway
          </Button>
          {only && (
            <Button size="lg" variant="accent" disabled={busy} onClick={() => navigate(only.path, { state: stateFor(only) })}>
              {only.path.startsWith('/pages/') ? 'Go to the page' : 'Go to the note'}
            </Button>
          )}
        </>
      }
    >
      <ul className="ml-unsaved">
        {unsaved.map((work, at) => (
          <li key={at}>
            {work.kind === 'study-ai' ? (
              <strong>Study AI</strong>
            ) : work.elsewhere ? (
              <strong>{work.title}</strong>
            ) : (
              <Link to={work.path} state={stateFor(work)}>{work.title}</Link>
            )}
            <span>
              {kinds[work.kind](work.count)}
              {isElsewhere(work) && ', in another tab'}
            </span>
          </li>
        ))}
      </ul>
    </AlertDialog>
  );
}

function Ask({
  deletes,
  count,
  online,
  busy,
  onClose,
  onAnyway,
  onSend,
}: {
  deletes: string;
  count: number;
  online: boolean;
  busy: boolean;
  onClose: (open: boolean) => void;
  onAnyway: () => void;
  onSend: (count: number) => void;
}) {
  return (
    <AlertDialog
      open
      wide
      onOpenChange={onClose}
      title={count === 1 ? '1 edit hasn’t reached your account' : `${count} edits haven’t reached your account`}
      description={
        count === 1
          ? online
            ? `Signing out deletes ${deletes}. Wait a moment and it’ll be sent first, or sign out and lose it.`
            : `You’re offline, so it can’t be sent yet. Signing out deletes ${deletes}, and this edit with it.`
          : online
            ? `Signing out deletes ${deletes}. Wait a moment and they’ll be sent first, or sign out and lose them.`
            : `You’re offline, so they can’t be sent yet. Signing out deletes ${deletes}, and these edits with it.`
      }
      actions={
        <>
          <AlertDialogClose>Cancel</AlertDialogClose>
          <Button size="lg" variant="danger-outline" disabled={busy} onClick={onAnyway}>
            Sign out anyway
          </Button>
          <Button size="lg" variant="accent" disabled={busy} onClick={() => onSend(count)}>
            {online ? (count === 1 ? 'Send it, then sign out' : 'Send them, then sign out') : 'Wait for a connection'}
          </Button>
        </>
      }
    />
  );
}

type Progress = { pending: Set<string>; sent: number; total: number };

/**
 * How many of the edits to send have reached the server, out of those unsent at the start and any made since. It
 * compares which notes are unsent from one read to the next, as a send and a new edit can land between two reads.
 */
function useProgress(userId: string, start: number) {
  const unsent = useQuery('documentsToPush', userId).data;
  const [progress, setProgress] = useState<Progress>();

  useEffect(() => {
    if (!unsent) return;
    const pending = new Set(unsent.map((doc) => doc.id));
    setProgress((before) => {
      if (!before) return { pending, sent: Math.max(0, start - pending.size), total: Math.max(start, pending.size) };
      const sent = [...before.pending].filter((id) => !pending.has(id)).length;
      const added = [...pending].filter((id) => !before.pending.has(id)).length;
      return { pending, sent: before.sent + sent, total: before.total + added };
    });
  }, [unsent, start]);

  return progress ?? { sent: 0, total: start };
}

function Waiting({
  userId,
  start,
  online,
  onClose,
  onStay,
}: {
  userId: string;
  start: number;
  online: boolean;
  onClose: (open: boolean) => void;
  onStay: () => void;
}) {
  const { sent, total } = useProgress(userId, start);
  return (
    <AlertDialog
      open
      onOpenChange={onClose}
      title={online ? `Sending ${edits(total)}…` : 'Waiting for a connection…'}
      description={
        <span role="status">
          {online
            ? `${sent} of ${total} sent. You’ll be signed out once ${total === 1 ? 'it’s' : 'they’re all'} in your account.`
            : `You’ll be signed out once you’re back online and your ${edits(total)} ${total === 1 ? 'has' : 'have'} been sent.`}
        </span>
      }
      actions={
        <Button size="lg" onClick={onStay}>
          Stay signed in
        </Button>
      }
    />
  );
}
