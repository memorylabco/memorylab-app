import { useEffect, useRef, useState } from 'react';

import { useAccount } from '../account/useAccount';
import { AlertDialog, AlertDialogClose } from '../components/AlertDialog';
import { Button } from '../components/Button';
import { useToast } from '../components/Toast';
import { useOnline } from '../frame/frameData';
import { useQuery } from '../storage/StorageProvider';
import './StorageScreens.css';

type Step = { name: 'ask' | 'waiting'; count: number };

const edits = (count: number) => `${count} ${count === 1 ? 'edit' : 'edits'}`;
const couldntSignOut = 'Couldn’t sign out. Try again.';

/**
 * Signs out at once when every edit has reached the server, and otherwise warns first, offering to send them or to
 * sign out anyway. `link` draws it as a link, for a line of text, and `deletes` names what signing out deletes.
 */
export function SignOutButton({
  look = 'button',
  deletes = 'this browser’s copy of your notes',
}: {
  look?: 'button' | 'link';
  deletes?: string;
}) {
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
      const unsent = await account.signOutIfSent();
      if (unsent > 0) setStep({ name: 'ask', count: unsent });
    });

  const sendThenSignOut = (count: number) => {
    const controller = new AbortController();
    waiting.current = controller;
    setStep({ name: 'waiting', count });
    account.sendThenSignOut(controller.signal).catch(() => {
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
    look === 'link' ? (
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
      {step?.name === 'ask' && (
        <Ask deletes={deletes} count={live > 0 ? live : step.count} online={online} busy={busy} onClose={close} onAnyway={() => run(account.signOut)} onSend={sendThenSignOut} />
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
