import type { ReactNode } from 'react';
import { copy, type Mode } from './copy';
import { ModePreview } from './web';
import './phone.css';

const logoPaths = (
  <>
    <path d="M14 64 A36 36 0 0 1 86 58 Q86 76 76 88" />
    <path d="M27 64 A23 23 0 0 1 73 60 Q73 76 76 88" />
    <path d="M40 64 A10 10 0 0 1 60 62 Q62 76 76 88" />
  </>
);

function StatusBar() {
  return (
    <div className="ph-status" aria-hidden="true">
      <span>9:41</span>
      <span className="ph-status-icons">
        <svg width="18" height="12" viewBox="0 0 18 12" fill="currentColor">
          <rect x="0" y="8" width="3" height="4" rx="1" />
          <rect x="5" y="5.5" width="3" height="6.5" rx="1" />
          <rect x="10" y="3" width="3" height="9" rx="1" />
          <rect x="15" y="0" width="3" height="12" rx="1" />
        </svg>
        <svg width="16" height="12" viewBox="0 0 16 12" fill="currentColor">
          <path d="M8 2.5c2.3 0 4.4.9 6 2.4l1.2-1.3A10.3 10.3 0 0 0 8 .7 10.3 10.3 0 0 0 .8 3.6L2 4.9a8.6 8.6 0 0 1 6-2.4zm0 3.6c1.3 0 2.5.5 3.4 1.3l1.2-1.3A6.7 6.7 0 0 0 8 4.3c-1.8 0-3.4.7-4.6 1.8l1.2 1.3c.9-.8 2.1-1.3 3.4-1.3zM8 9.7l1.9-2A2.8 2.8 0 0 0 8 7a2.8 2.8 0 0 0-1.9.7z" />
        </svg>
        <svg width="27" height="13" viewBox="0 0 27 13" fill="none">
          <rect x="0.5" y="0.5" width="23" height="12" rx="3.5" stroke="currentColor" opacity="0.4" />
          <rect x="2" y="2" width="20" height="9" rx="2" fill="currentColor" />
          <path d="M25 4.5v4c.8-.3 1.3-1.1 1.3-2s-.5-1.7-1.3-2z" fill="currentColor" opacity="0.4" />
        </svg>
      </span>
    </div>
  );
}

function Phone({ dark = false, children }: { dark?: boolean; children: ReactNode }) {
  return (
    <div className={dark ? 'ph ph-auth' : 'ph'}>
      <StatusBar />
      <div className="ph-screen">{children}</div>
      <div className="ph-home-indicator" />
    </div>
  );
}

export function PhoneSignIn() {
  return (
    <Phone dark>
      <div className="ph-auth-body">
        <div className="ph-auth-logo" role="img" aria-label="Memory Lab logo">
          <svg width="70" height="70" viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round">
            {logoPaths}
          </svg>
        </div>
        <div className="ph-auth-heading">
          <h1>
            Capture it once.
            <br />
            Remember it for good.
          </h1>
          <p>{copy.phoneSignIn}</p>
        </div>
      </div>
      <div className="ph-auth-actions">
        <button type="button" className="ph-auth-button" data-variant="light">
          <svg width="18" height="20" viewBox="0 0 18 20" fill="currentColor">
            <path d="M14.6 10.6c0-2.6 2.1-3.8 2.2-3.9-1.2-1.8-3.1-2-3.7-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9C4 4.8 2.3 5.8 1.4 7.4c-1.9 3.3-.5 8.1 1.3 10.8.9 1.3 1.9 2.7 3.3 2.7 1.3-.1 1.8-.9 3.4-.9 1.6 0 2 .9 3.4.8 1.4 0 2.3-1.3 3.2-2.6 1-1.5 1.4-2.9 1.4-3-.1 0-2.8-1.1-2.8-4.6zM12 2.9c.7-.9 1.2-2 1.1-3.2-1 0-2.3.7-3 1.6-.7.8-1.2 2-1.1 3.1 1.1.1 2.3-.6 3-1.5z" />
          </svg>
          Continue with Apple
        </button>
        <button type="button" className="ph-auth-button" data-variant="filled">
          <span className="ph-auth-google">G</span>
          Continue with Google
        </button>
        <button type="button" className="ph-auth-button">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="5" width="18" height="14" rx="2" />
            <path d="M3 7l9 6 9-6" />
          </svg>
          Continue with email
        </button>
        <p className="ph-auth-small">
          By continuing you agree to the <u>Terms</u> and <u>Privacy Policy</u>.
        </p>
      </div>
    </Phone>
  );
}

export function PhoneFirstSync() {
  return (
    <Phone>
      <div className="ph-sync">
        <h1 className="ph-title">{copy.sync.title}</h1>
        <div className="ph-sync-count">
          <span>{copy.sync.count}</span>
          {copy.sync.unit}
        </div>
        <p className="ph-text">{copy.sync.phone}</p>
      </div>
      <div className="ph-sync-account">
        Signed in as {copy.email}. <strong>Sign out</strong>
      </div>
    </Phone>
  );
}

function Step({ step, of, skip = true, actions, children }: { step?: number; of?: number; skip?: boolean; actions: ReactNode; children: ReactNode }) {
  return (
    <Phone>
      <div className="ph-top">
        <span className="ph-top-side">
          {step !== undefined && step > 1 && (
            <span className="ph-back">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M15 6l-6 6 6 6" />
              </svg>
              {copy.back}
            </span>
          )}
        </span>
        {of && (
          <span className="ph-dots" aria-label={`Step ${step} of ${of}`}>
            {Array.from({ length: of }, (_, index) => (
              <span key={index} data-on={index < step! || undefined} />
            ))}
          </span>
        )}
        <span className="ph-top-side">{skip && <span className="ph-skip">{copy.skip}</span>}</span>
      </div>
      <div className="ph-body">{children}</div>
      <div className="ph-actions">{actions}</div>
    </Phone>
  );
}

function Primary({ children, disabled = false }: { children: ReactNode; disabled?: boolean }) {
  return (
    <button type="button" className="ph-primary" disabled={disabled}>
      {children}
    </button>
  );
}

function Secondary({ children }: { children: ReactNode }) {
  return (
    <button type="button" className="ph-secondary">
      {children}
    </button>
  );
}

const icons = {
  capture: <path d="M12 5v14M5 12h14" />,
  connect: (
    <>
      <circle cx="6" cy="6" r="2.5" />
      <circle cx="18" cy="8" r="2.5" />
      <circle cx="10" cy="18" r="2.5" />
      <path d="M8.4 6.4l7.1 1.2M6.8 8.4l2.3 7.2M16.4 10l-4.6 6.1" />
    </>
  ),
  revise: (
    <>
      <rect x="4" y="7" width="12" height="14" rx="2" />
      <path d="M8 3h10a2 2 0 0 1 2 2v12" />
    </>
  ),
};

function Features({ items }: { items: readonly { icon: keyof typeof icons; title: string; text: string }[] }) {
  return (
    <ul className="ph-features">
      {items.map((item) => (
        <li key={item.title}>
          <span className="ph-feature-icon">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              {icons[item.icon]}
            </svg>
          </span>
          <span>
            <strong>{item.title}</strong>
            <span>{item.text}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function Heading({ title, text, logo = false }: { title: string; text: string; logo?: boolean }) {
  return (
    <div className="ph-heading">
      {logo && (
        <span className="ph-logo-mark">
          <svg width="36" height="36" viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round">
            {logoPaths}
          </svg>
        </span>
      )}
      <h1 className="ph-title">{title}</h1>
      <p className="ph-text">{text}</p>
    </div>
  );
}

export function PhoneWelcome() {
  return (
    <Step step={1} of={4} actions={<Primary>{copy.welcome.button}</Primary>}>
      <Heading logo title={copy.welcome.title} text={copy.welcome.text} />
      <Features items={copy.welcome.phone} />
    </Step>
  );
}

export function PhoneWhatsNew() {
  return (
    <Step step={1} of={3} actions={<Primary>{copy.whatsNew.button}</Primary>}>
      <Heading logo title={copy.whatsNew.title} text={copy.whatsNew.phoneText} />
      <Features items={copy.whatsNew.phone} />
    </Step>
  );
}

export function PhoneMode() {
  const chosen: Mode = 'autopilot';
  return (
    <Step
      step={2}
      of={4}
      actions={
        <>
          <Primary>{copy.mode.button}</Primary>
          <p className="ph-hint">{copy.mode.laterPhone}</p>
        </>
      }
    >
      <Heading title={copy.mode.title} text={copy.mode.text} />
      <div className="ph-modes" role="radiogroup" aria-label={copy.mode.title}>
        {(['autopilot', 'copilot'] as const).map((mode) => (
          <div key={mode} className="ph-mode" role="radio" aria-checked={mode === chosen} data-on={mode === chosen || undefined}>
            <span className="ph-radio" />
            <span className="ph-mode-text">
              <strong>{copy.mode[mode].label}</strong>
              <span>{copy.mode[mode].text}</span>
              <ModePreview mode={mode} />
            </span>
          </div>
        ))}
      </div>
      <p className="ph-either">{copy.mode.eitherWay}</p>
    </Step>
  );
}

export function PhoneDecks() {
  const subjects = [...copy.decks.picked.filter((one) => !copy.decks.subjects.includes(one)), ...copy.decks.subjects];
  return (
    <Step
      step={3}
      of={4}
      skip={false}
      actions={
        <>
          <Primary>{copy.decks.button(copy.decks.picked.length)}</Primary>
          <Secondary>{copy.decks.later}</Secondary>
        </>
      }
    >
      <Heading title={copy.decks.title} text={copy.decks.text} />
      <div className="ph-chips">
        {subjects.map((subject) => (
          <span key={subject} className="ph-chip" data-on={copy.decks.picked.includes(subject) || undefined}>
            {subject}
          </span>
        ))}
      </div>
      <div className="ph-field">{copy.decks.placeholder}</div>
    </Step>
  );
}

function ReminderBody() {
  return (
    <>
      <Heading title={copy.reminder.title} text={copy.reminder.text} />
      <div className="ph-wheel" aria-label={`Reminder time, ${copy.reminder.time}`}>
        <div className="ph-wheel-band" />
        {[
          ['6', '58', ''],
          ['7', '59', 'am'],
          ['8', '00', 'am'],
          ['9', '01', 'pm'],
          ['10', '02', ''],
        ].map(([hour, minute, half], index) => (
          <div key={hour} className="ph-wheel-row" data-distance={Math.abs(index - 2)}>
            <span>{hour}</span>
            <span>{minute}</span>
            <span>{half}</span>
          </div>
        ))}
      </div>
      <div className="ph-notification">
        <span className="ph-notification-icon">
          <svg width="20" height="20" viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeWidth="11" strokeLinecap="round" strokeLinejoin="round">
            {logoPaths}
          </svg>
        </span>
        <span className="ph-notification-text">
          <span className="ph-notification-top">
            <strong>Memory Lab</strong>
            <span>8:00 am</span>
          </span>
          {copy.reminder.notification}
        </span>
      </div>
    </>
  );
}

export function PhoneReminder({ alone = false }: { alone?: boolean }) {
  return (
    <Step
      step={alone ? undefined : 4}
      of={alone ? undefined : 4}
      skip={false}
      actions={
        <>
          <Primary>{copy.reminder.button}</Primary>
          <Secondary>{copy.reminder.later}</Secondary>
          <p className="ph-hint">{copy.reminder.hint}</p>
        </>
      }
    >
      <ReminderBody />
    </Step>
  );
}

function SystemAlert({ title, text, deny, allow }: { title: string; text: string; deny: string; allow: string }) {
  return (
    <div className="ph-alert-scrim">
      <div className="ph-alert" role="alertdialog" aria-label={title}>
        <div className="ph-alert-text">
          <strong>{title}</strong>
          <span>{text}</span>
        </div>
        <div className="ph-alert-buttons">
          <span>{deny}</span>
          <span>{allow}</span>
        </div>
      </div>
    </div>
  );
}

export function PhoneNotificationsPrompt() {
  return (
    <div className="ph-under-alert">
      <PhoneReminder />
      <SystemAlert {...copy.system.notifications} />
    </div>
  );
}

export function PhoneMicrophonePrompt() {
  return (
    <div className="ph-under-alert">
      <Phone>
        <div className="ph-ai-header">
          <span className="ph-ai-close">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </span>
          <strong>New conversation</strong>
          <span className="ph-ai-close-space" />
        </div>
        <div className="ph-ai-welcome">
          <h1 className="ph-title">What do you want to remember?</h1>
          <p className="ph-text">
            Tell me a word, a fact or an idea. I’ll draft the note and its card, and nothing is added to your notes until you
            save it.
          </p>
          <div className="ph-ai-examples">
            <span>Add the word ubiquitous</span>
            <span>Add these: ephemeral, laconic, sanguine</span>
            <span>How vaccines train the immune system</span>
          </div>
        </div>
        <div className="ph-ai-composer">
          <div className="ph-ai-field">Tell Study AI what to remember</div>
          <div className="ph-ai-actions">
            <span className="ph-ai-mic" data-on>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="9" y="3" width="6" height="11" rx="3" />
                <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
              </svg>
            </span>
            <span className="ph-ai-plain">Write it myself</span>
            <span className="ph-ai-spacer" />
            <span className="ph-ai-send">Send</span>
          </div>
        </div>
      </Phone>
      <SystemAlert {...copy.system.microphone} />
    </div>
  );
}
