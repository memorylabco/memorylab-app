import { useState, type ReactNode } from 'react';
import { AuthLayout, EmailForm, ProviderButton } from '../../src/auth/SignInParts';
import { Button } from '../../src/components/Button';
import { CheckIcon, ChevronLeftIcon, ConnectionsIcon, NotesIcon, ReviseIcon, StudyAIIcon } from '../../src/components/icons';
import { RadioGroup } from '../../src/components/RadioGroup';
import '../../src/storageScreens/StorageScreens.css';
import '../../src/v1Leftovers/V1Leftovers.css';
import { copy, type Mode } from './copy';
import './web.css';

const noop = () => {};

export function WebSignIn() {
  return (
    <AuthLayout>
      <div className="ml-signin-heading">
        <h1>Sign in to Memory Lab</h1>
        <p className="ml-signin-text">Capture notes anywhere, and revise each one just before you’d forget it.</p>
      </div>
      <div className="ml-signin-stack">
        <ProviderButton provider="apple" onClick={noop} />
        <ProviderButton provider="google" onClick={noop} />
      </div>
      <div className="ml-signin-or">
        <span />
        or
        <span />
      </div>
      <EmailForm submitLabel="Email me a sign-in link" busy={false} onSubmit={noop} />
      <p className="ml-signin-hint">New here? Signing in creates your account. No password needed.</p>
    </AuthLayout>
  );
}

export function WebFirstSync() {
  return (
    <AuthLayout footer={false}>
      <div className="ml-first-sync">
        <h1 className="ml-first-sync-heading">Getting your notes</h1>
        <div role="status" className="ml-first-sync-count">
          <span className="ml-first-sync-number">1,284</span> <span>items so far</span>
        </div>
        <p>This happens once in each browser. Memory Lab opens once everything has arrived, so keep this tab open.</p>
        <div className="ml-first-sync-account">
          <span>Signed in as {copy.email}.</span>
          <button type="button" className="ml-storage-link">
            Sign out
          </button>
        </div>
      </div>
    </AuthLayout>
  );
}

const leftovers = [
  { title: 'Present subjunctive — triggers', deck: 'Spanish verbs' },
  { title: 'Krebs cycle, in one line', deck: 'Cell Biology' },
  { title: 'Why the Treaty of Westphalia mattered', deck: null },
];

export function WebLeftovers() {
  return (
    <AuthLayout footer={false}>
      <div className="ml-v1-leftovers">
        <div className="ml-signin-heading">
          <h1>Notes from the old Memory Lab</h1>
          <p>
            This browser kept 3 notes that never reached your account, written as a guest or while offline. Choose the ones
            to add.
          </p>
        </div>
        <ul aria-label="Notes" className="ml-v1-leftovers-list">
          {leftovers.map((note) => (
            <li key={note.title} className="ml-v1-leftovers-note">
              <label>
                <input type="checkbox" aria-label={note.title} defaultChecked />
                <span className="ml-v1-leftovers-title">{note.title}</span>
                <span className="ml-v1-leftovers-deck">{note.deck ?? 'Ungrouped'}</span>
              </label>
            </li>
          ))}
        </ul>
        <div className="ml-v1-leftovers-actions">
          <Button variant="primary" size="lg">
            Add 3 notes
          </Button>
          <Button variant="ghost" size="lg">
            Don’t add them
          </Button>
        </div>
      </div>
    </AuthLayout>
  );
}

function Step({ step, of, skip = true, children }: { step: number; of: number; skip?: boolean; children: ReactNode }) {
  return (
    <div className="ob-web">
      <AuthLayout footer={false}>
        <div className="ob-web-top">
          {step > 1 && (
            <Button variant="ghost" size="sm" className="ob-web-back">
              <ChevronLeftIcon /> {copy.back}
            </Button>
          )}
          <span className="ob-dots" aria-label={`Step ${step} of ${of}`}>
            {Array.from({ length: of }, (_, index) => (
              <span key={index} data-on={index < step || undefined} />
            ))}
          </span>
          {skip && (
            <Button variant="ghost" size="sm" className="ob-web-skip">
              {copy.skip}
            </Button>
          )}
        </div>
        {children}
      </AuthLayout>
    </div>
  );
}

function Heading({ title, text }: { title: string; text: ReactNode }) {
  return (
    <div className="ob-web-heading">
      <h1>{title}</h1>
      <p>{text}</p>
    </div>
  );
}

const featureIcons = { capture: <StudyAIIcon />, connect: <ConnectionsIcon />, revise: <ReviseIcon />, notes: <NotesIcon /> };

function Features({ items }: { items: readonly { icon: keyof typeof featureIcons; title: string; text: string }[] }) {
  return (
    <ul className="ob-web-features">
      {items.map((item) => (
        <li key={item.title}>
          <span className="ob-web-feature-icon">{featureIcons[item.icon]}</span>
          <span>
            <strong>{item.title}</strong>
            <span>{item.text}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function StoreLinks() {
  return (
    <div className="ob-web-phone">
      <span>
        <strong>{copy.phoneApp.title}</strong> {copy.phoneApp.text}
      </span>
      <span className="ob-web-stores">
        <Button size="sm">App Store</Button>
        <Button size="sm">Google Play</Button>
      </span>
    </div>
  );
}

export function WebWelcome() {
  return (
    <Step step={1} of={3}>
      <Heading title={copy.welcome.title} text={copy.welcome.text} />
      <Features items={copy.welcome.web} />
      <StoreLinks />
      <Button variant="primary" size="lg" className="ob-web-wide">
        {copy.welcome.button}
      </Button>
    </Step>
  );
}

export function WebWhatsNew() {
  return (
    <Step step={1} of={2}>
      <Heading title={copy.whatsNew.title} text={copy.whatsNew.text} />
      <Features items={copy.whatsNew.web} />
      <StoreLinks />
      <Button variant="primary" size="lg" className="ob-web-wide">
        {copy.whatsNew.button}
      </Button>
    </Step>
  );
}

export function ModePreview({ mode }: { mode: Mode }) {
  const { example } = copy.mode;
  return (
    <span className="ob-preview" data-mode={mode}>
      <span className="ob-preview-row">
        <span className="ob-preview-note">{example.note}</span>
        {mode === 'autopilot' ? (
          <span className="ob-preview-done">
            <CheckIcon size={12} /> {example.filed}
          </span>
        ) : (
          <>
            <span className="ob-preview-button" data-primary>
              {example.add}
            </span>
            <span className="ob-preview-button">{example.change}</span>
          </>
        )}
      </span>
      <span className="ob-preview-row">
        <span className="ob-preview-chip">{example.deck}</span>
        <span className="ob-preview-chip">{example.tag}</span>
      </span>
    </span>
  );
}

export function WebMode() {
  const [mode, setMode] = useState<Mode>('autopilot');
  return (
    <Step step={2} of={3}>
      <Heading title={copy.mode.title} text={copy.mode.text} />
      <div className="ob-web-modes">
        <RadioGroup
          label={<span className="ml-visually-hidden">{copy.mode.title}</span>}
          value={mode}
          onValueChange={setMode}
          options={(['autopilot', 'copilot'] as const).map((value) => ({
            value,
            label: copy.mode[value].label,
            description: (
              <>
                {copy.mode[value].text}
                <ModePreview mode={value} />
              </>
            ),
          }))}
        />
      </div>
      <div className="ob-web-either">
        <ConnectionsIcon />
        <span>{copy.mode.eitherWay}</span>
      </div>
      <div className="ob-web-actions">
        <Button variant="primary" size="lg" className="ob-web-wide">
          {copy.mode.button}
        </Button>
        <p className="ml-signin-hint">{copy.mode.later}</p>
      </div>
    </Step>
  );
}

export function WebDecks() {
  const [picked, setPicked] = useState<string[]>(copy.decks.picked);
  const toggle = (subject: string) =>
    setPicked((before) => (before.includes(subject) ? before.filter((one) => one !== subject) : [...before, subject]));
  const subjects = [...copy.decks.picked.filter((one) => !copy.decks.subjects.includes(one)), ...copy.decks.subjects];
  return (
    <Step step={3} of={3} skip={false}>
      <Heading title={copy.decks.title} text={copy.decks.text} />
      <div className="ob-chips">
        {subjects.map((subject) => (
          <button key={subject} type="button" className="ob-chip" data-on={picked.includes(subject) || undefined} onClick={() => toggle(subject)}>
            {picked.includes(subject) && <CheckIcon size={12} />}
            {subject}
          </button>
        ))}
      </div>
      <div className="ob-web-add">
        <input className="ml-signin-input" placeholder={copy.decks.placeholder} aria-label={copy.decks.field} />
        <Button size="lg">{copy.decks.add}</Button>
      </div>
      <div className="ob-web-actions">
        <Button variant="primary" size="lg" className="ob-web-wide" disabled={picked.length === 0}>
          {copy.decks.button(picked.length)}
        </Button>
        <Button variant="ghost" size="lg" className="ob-web-wide">
          {copy.decks.later}
        </Button>
      </div>
    </Step>
  );
}
