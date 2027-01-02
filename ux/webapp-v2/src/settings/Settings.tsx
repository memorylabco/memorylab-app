import { aiModeOf, mayUseAi, type AiMode, type ContentDocument } from '@memorylab/core';
import { useEffect, useId, useState, type ComponentProps, type ReactNode } from 'react';
import { Outlet, useNavigate } from 'react-router';

import { useAccount } from '../account/useAccount';
import { useAuth } from '../auth/AuthProvider';
import { connectorUrl } from '../auth/config';
import { AlertDialog, AlertDialogClose } from '../components/AlertDialog';
import { Button } from '../components/Button';
import { Dialog } from '../components/Dialog';
import { RadioGroup } from '../components/RadioGroup';
import { ProfileIcon } from '../components/icons';
import { Select } from '../components/Select';
import { Switch } from '../components/Switch';
import { Tabs } from '../components/Tabs';
import { useToast } from '../components/Toast';
import { useOpenedOverScreen, useSettingsOpen } from '../frame/screenLocation';
import { useSettingsTitle } from '../frame/screenTitle';
import { revisionSettings } from '../revision/revision';
import { useStorage } from '../storage/StorageProvider';
import { SignOutButton } from '../storageScreens/SignOut';
import { ThemeToggle } from '../theme/ThemeToggle';
import {
  longestGapChoices,
  reminderAt,
  reminderOf,
  reminderTimeChoices,
  sessionLimitChoices,
  targetRecallChoices,
} from './choices';
import { useSettingsTab } from './settingsTab';
import './Settings.css';

const aiModes = [
  { value: 'autopilot', label: 'Autopilot', description: 'AI files your new notes in a deck and tags them for you.' },
  { value: 'copilot', label: 'Copilot', description: 'AI suggests a deck and tags for your new notes, and asks before adding them.' },
] as const;

const extensionUrl = 'https://chromewebstore.google.com/detail/memorylabco/ghocgpchgoimajkinghlhhjcmbbdoiom';
const connectorHelpUrl = 'https://www.memorylab.co/connectors';

/** The settings document, `read` false until it has been read: an account with none reads as undefined. */
function useSettingsDocument(userId: string) {
  const storage = useStorage();
  const [state, setState] = useState<{ read: boolean; doc?: ContentDocument; error?: Error }>({ read: false });

  useEffect(() => {
    let stopped = false;
    const read = () =>
      storage.read('settings', userId).then(
        (doc) => !stopped && setState({ read: true, doc }),
        (error: Error) => !stopped && setState((previous) => ({ ...previous, error })),
      );
    read();
    const unsubscribe = storage.onChange(read);
    return () => {
      stopped = true;
      unsubscribe();
    };
  }, [storage, userId]);

  return state;
}

/** The screen at the address, with Settings over it while that is open. */
export function SettingsOverScreen() {
  const navigate = useNavigate();
  const open = useSettingsOpen();
  const overScreen = useOpenedOverScreen();
  const close = () => (overScreen ? navigate(-1) : navigate('/', { replace: true }));
  return (
    <>
      <Outlet />
      {open && <Settings onClose={close} />}
    </>
  );
}

function Settings({ onClose }: { onClose: () => void }) {
  useSettingsTitle();
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const storage = useStorage();
  const toast = useToast();
  const { read, doc, error } = useSettingsDocument(userId);
  const settings = revisionSettings(doc);
  const reminder = reminderOf(doc);
  const ready = read && !!userId;
  const [tab, chooseTab] = useSettingsTab();

  const failed = () => toast.show({ title: 'Couldn’t save that setting. Try again.' });
  const change = (changes: Record<string, unknown>) => storage.write('changeSettings', userId, changes).catch(failed);
  const changeAiMode = (mode: AiMode) => storage.write('changeAiMode', userId, mode).catch(failed);

  const unread = error && !read && (
    <p role="alert" className="settings-error">
      Couldn’t read your settings.
    </p>
  );

  const revision = (
    <div className="settings-tab settings-section">
      {unread}
      <Row label="Notes per session" description="The rest wait for your next session.">
        {(describedBy) => (
          <Select
            describedBy={describedBy}
            label="Notes per session"
            hideLabel
            disabled={!ready}
            items={sessionLimitChoices(settings.sessionLimit)}
            value={String(settings.sessionLimit)}
            onValueChange={(value) => change({ revisionNotesCount: Number(value) })}
          />
        )}
      </Row>
      <Row label="Target recall" description="Higher means more reviews and fewer forgotten notes.">
        {(describedBy) => (
          <Select
            describedBy={describedBy}
            label="Target recall"
            hideLabel
            disabled={!ready}
            items={targetRecallChoices}
            value={String(settings.targetRecall)}
            onValueChange={(value) => change({ targetRecall: Number(value) })}
          />
        )}
      </Row>
      <Row label="Longest gap" description="The most time between two reviews of a note.">
        {(describedBy) => (
          <Select
            describedBy={describedBy}
            label="Longest gap"
            hideLabel
            disabled={!ready}
            items={longestGapChoices}
            value={String(settings.longestGapDays)}
            onValueChange={(value) => change({ longestGapDays: Number(value) })}
          />
        )}
      </Row>
      <Switch
        label="Forgot button"
        description="Adds a third button for notes you couldn’t recall. They come back tomorrow."
        disabled={!ready}
        checked={settings.forgotButton}
        onCheckedChange={(on) => change({ forgotButton: on })}
      />
      <Switch
        label="Email me when notes are due"
        description="One email a day at most."
        disabled={!ready}
        checked={reminder.on}
        onCheckedChange={(on) => change(on ? { reminderEnabled: true, ...reminderAt(reminder.time) } : { reminderEnabled: false })}
      />
      {reminder.on && (
        <Row label="Send it at" description="In your time zone, taken from this device.">
          {(describedBy) => (
            <Select
              describedBy={describedBy}
              label="Send it at"
              hideLabel
              disabled={!ready}
              items={reminderTimeChoices(reminder.time)}
              value={reminder.time}
              onValueChange={(time) => change(reminderAt(time))}
            />
          )}
        </Row>
      )}
    </div>
  );

  const ai = (
    <div className="settings-tab settings-section">
      {unread}
      <Switch
        label="Use AI"
        description={mayUseAi(doc) ? 'AI on Microsoft Azure reads your notes to help you learn.' : 'Your notes aren’t sent to AI.'}
        disabled={!ready}
        checked={mayUseAi(doc)}
        onCheckedChange={(on) => storage.write('answerAi', userId, on).catch(failed)}
      />
      {mayUseAi(doc) && (
        <>
          <RadioGroup
            label="AI for new notes"
            options={aiModes}
            value={aiModeOf(doc)}
            disabled={!ready}
            onValueChange={changeAiMode}
          />
          <p className="settings-note settings-paragraph">
            Only notes you make from now on follow this. Notes you already have stay as they are.
          </p>
        </>
      )}
    </div>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} title="Settings" size="lg">
      <Tabs
        label="Settings"
        value={tab}
        onValueChange={chooseTab}
        sameHeight
        tabs={[
          { value: 'profile', label: 'Profile', panel: <ProfileSettings email={user?.email} /> },
          { value: 'revision', label: 'Revision', panel: revision },
          { value: 'ai', label: 'AI', panel: ai },
          { value: 'capture', label: 'Capture', panel: <CaptureSettings /> },
        ]}
      />
    </Dialog>
  );
}

function ProfileSettings({ email }: { email?: string | null }) {
  return (
    <div className="settings-tab settings">
      <div className="settings-who">
        <span className="settings-avatar" aria-hidden="true">
          <ProfileIcon />
        </span>
        <span className="settings-name">{email ?? 'Signed in'}</span>
        <SignOutButton />
      </div>

      <Section title="Appearance">
        <div className="settings-row">
          <span className="settings-label">Theme</span>
          <ThemeToggle />
        </div>
      </Section>

      <Section title="Account">
        <Row label="Delete account" description="Deletes your notes, decks and pages on every device. This can’t be undone.">
          {(describedBy) => <DeleteAccount describedBy={describedBy} />}
        </Row>
      </Section>
    </div>
  );
}

function CaptureSettings() {
  const toast = useToast();
  const copyAddress = async () => {
    try {
      await navigator.clipboard.writeText(connectorUrl);
      toast.show({ title: 'Address copied' });
    } catch {
      toast.show({ title: 'Couldn’t copy the address. Select it and copy it yourself.' });
    }
  };
  return (
    <div className="settings-tab">
      <Section title="Capture from elsewhere">
        <Row label="Chrome extension" description="Save a note from any web page.">
          {(describedBy) => (
            <ButtonLink href={extensionUrl} aria-describedby={describedBy}>
              Get the extension
            </ButtonLink>
          )}
        </Row>
        <Row label="Claude and ChatGPT" description="Say “add this to Memory Lab” and it becomes a note. Ask either one to find your notes.">
          {(describedBy) => (
            <ButtonLink href={connectorHelpUrl} aria-label="Set it up in Claude and ChatGPT, opens in a new tab" aria-describedby={describedBy}>
              Set it up
            </ButtonLink>
          )}
        </Row>
        <Row label="Address for Claude and ChatGPT" description={connectorUrl}>
          {(describedBy) => (
            <Button aria-label="Copy the connector’s address" aria-describedby={describedBy} onClick={() => void copyAddress()}>
              Copy
            </Button>
          )}
        </Row>
      </Section>
    </div>
  );
}

function ButtonLink(props: ComponentProps<'a'>) {
  return <a {...props} target="_blank" rel="noreferrer" className="ml-button" data-variant="secondary" data-size="md" />;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="settings-section" aria-labelledby={id}>
      <h3 id={id} className="settings-section-title">
        {title}
      </h3>
      {children}
    </section>
  );
}

// The control carries the label for assistive technology, so the visible one is hidden from it.
function Row({ label, description, children }: { label: string; description: string; children: (describedBy: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="settings-row">
      <span className="settings-row-text">
        <span className="settings-label" aria-hidden="true">
          {label}
        </span>
        <span id={id} className="settings-note">
          {description}
        </span>
      </span>
      {children(id)}
    </div>
  );
}

function DeleteAccount({ describedBy }: { describedBy: string }) {
  const { deleteAccount } = useAccount();
  const [open, setOpen] = useState(false);
  const [understood, setUnderstood] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [failed, setFailed] = useState(false);

  const openChange = (next: boolean) => {
    if (deleting) return;
    setOpen(next);
    if (!next) {
      setUnderstood(false);
      setFailed(false);
    }
  };

  const remove = async () => {
    setDeleting(true);
    setFailed(false);
    try {
      await deleteAccount();
    } catch {
      setFailed(true);
      setDeleting(false);
    }
  };

  return (
    <>
      <Button variant="danger-outline" aria-describedby={describedBy} onClick={() => setOpen(true)}>
        Delete account…
      </Button>
      {open && (
        <AlertDialog
          open
          onOpenChange={openChange}
          title="Delete your account?"
          description="This permanently deletes everything in Memory Lab, on every device, including the phone app and the Chrome extension."
          actions={
            <>
              <AlertDialogClose disabled={deleting}>Keep my account</AlertDialogClose>
              <Button size="lg" variant="danger" disabled={!understood || deleting} onClick={remove}>
                {deleting ? 'Deleting…' : 'Delete my account'}
              </Button>
            </>
          }
        >
          <p className="settings-delete-note">Your sign-in is disconnected from Memory Lab. Signing in again later starts a new, empty account.</p>
          <label className="settings-understand">
            <input type="checkbox" checked={understood} disabled={deleting} onChange={(event) => setUnderstood(event.target.checked)} />
            I understand this can’t be undone.
          </label>
          {failed && (
            <p role="alert" className="settings-error">
              Couldn’t delete your account. Check your connection and try again.
            </p>
          )}
        </AlertDialog>
      )}
    </>
  );
}
