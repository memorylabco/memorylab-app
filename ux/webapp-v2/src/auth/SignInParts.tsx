import { Field } from '@base-ui/react/field';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '../components/Button';
import { providerName, type Provider } from './contentApi';
import './SignIn.css';

export function AuthLayout({ badge, footer = true, children }: { badge?: string; footer?: boolean; children: ReactNode }) {
  return (
    <div className="ml-signin">
      <div className="ml-signin-brand">
        <span className="ml-signin-logo">
          <svg width="28" height="28" viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M14 64 A36 36 0 0 1 86 58 Q86 76 76 88" />
            <path d="M27 64 A23 23 0 0 1 73 60 Q73 76 76 88" />
            <path d="M40 64 A10 10 0 0 1 60 62 Q62 76 76 88" />
          </svg>
        </span>
        <span className="ml-signin-name">Memory Lab</span>
        {badge && <span className="ml-signin-badge">{badge}</span>}
      </div>
      <main className="ml-signin-card">{children}</main>
      {footer && (
        <p className="ml-signin-terms">
          By continuing you agree to the{' '}
          <a href="https://www.memorylab.co/terms-of-use" target="_blank" rel="noopener noreferrer">
            Terms
          </a>{' '}
          and{' '}
          <a href="https://www.memorylab.co/privacy-policy" target="_blank" rel="noopener noreferrer">
            Privacy policy
          </a>
          .
        </p>
      )}
    </div>
  );
}

export function Notice({ tone, icon, title, children }: { tone: 'accent' | 'danger' | 'done'; icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="ml-signin-notice">
      <span className="ml-signin-icon" data-tone={tone}>
        {icon}
      </span>
      <h1>{title}</h1>
      {children}
    </div>
  );
}

export function ErrorMessage({ children }: { children: ReactNode }) {
  return (
    <p className="ml-signin-error" role="alert">
      {children}
    </p>
  );
}

export function Working({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="ml-signin-notice">
      <div className="ml-signin-progress" role="progressbar" aria-label={title}>
        <div />
      </div>
      <h1>{title}</h1>
      {children}
    </div>
  );
}

export function ProviderButton({ provider, onClick }: { provider: Provider; onClick: () => void }) {
  return (
    <Button
      className={provider === 'apple' ? 'ml-signin-wide ml-signin-apple' : 'ml-signin-wide'}
      size="lg"
      variant={provider === 'apple' ? 'primary' : 'secondary'}
      onClick={onClick}
    >
      {provider === 'apple' ? <AppleIcon /> : <GoogleIcon />}
      Continue with {providerName[provider]}
    </Button>
  );
}

export function EmailForm({
  submitLabel,
  initialEmail = '',
  busy,
  onSubmit,
  secondary,
}: {
  submitLabel: string;
  initialEmail?: string;
  busy: boolean;
  onSubmit: (email: string) => void;
  secondary?: ReactNode;
}) {
  const [email, setEmail] = useState(initialEmail);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const address = email.trim();
    if (address) onSubmit(address);
  };
  return (
    <form className="ml-signin-stack" onSubmit={submit}>
      <Field.Root className="ml-signin-field">
        <Field.Label className="ml-signin-label">Email</Field.Label>
        <Field.Control
          className="ml-signin-input"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </Field.Root>
      <Button className="ml-signin-wide" size="lg" variant="accent" type="submit" disabled={busy}>
        {submitLabel}
      </Button>
      {secondary}
    </form>
  );
}

const resendAfter = 30;

export const couldntSend = 'We couldn’t send the link. Check the address and try again.';

export function LinkSent({ email, onResend, onBack }: { email: string; onResend: () => Promise<void>; onBack: () => void }) {
  const [sentAt, setSentAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const wait = Math.max(0, resendAfter - Math.floor((now - sentAt) / 1000));

  useEffect(() => {
    if (wait === 0) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [wait]);

  const resend = async () => {
    if (sending) return;
    setSending(true);
    setFailed(false);
    try {
      await onResend();
      const sent = Date.now();
      setSentAt(sent);
      setNow(sent);
    } catch {
      setFailed(true);
    } finally {
      setSending(false);
    }
  };

  return (
    <Notice tone="accent" icon={<MailIcon />} title="Check your email">
      <p className="ml-signin-text">
        We sent a sign-in link to <strong>{email}</strong>. Open it on this device to sign in.
      </p>
      {failed && <ErrorMessage>{couldntSend}</ErrorMessage>}
      <div className="ml-signin-stack ml-signin-full">
        <Button className="ml-signin-wide" size="lg" variant="secondary" disabled={wait > 0 || sending} onClick={resend}>
          {wait > 0 ? `Resend in ${wait} s` : 'Resend link'}
        </Button>
        <Button className="ml-signin-wide" size="lg" variant="ghost" onClick={onBack}>
          Use a different email
        </Button>
      </div>
      <p className="ml-signin-hint">Nothing there? Check your spam folder.</p>
    </Notice>
  );
}

function Svg({ children, strokeWidth = '2' }: { children: ReactNode; strokeWidth?: string }) {
  return (
    <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

export const MailIcon = () => (
  <Svg>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="M3 7l9 6 9-6" />
  </Svg>
);

export const ClockIcon = () => (
  <Svg>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </Svg>
);

export const PhoneIcon = () => (
  <Svg>
    <rect x="6.5" y="2.5" width="11" height="19" rx="2.5" />
    <path d="M11 18.5h2" />
  </Svg>
);

export const WarningIcon = () => (
  <Svg strokeWidth="2.2">
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7.5v5.5M12 16.5h.01" />
  </Svg>
);

export const DoneIcon = () => (
  <Svg strokeWidth="2.6">
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Svg>
);

const AppleIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M16.4 12.6c0-2.3 1.9-3.4 2-3.5-1.1-1.6-2.8-1.8-3.4-1.8-1.4-.1-2.8.9-3.5.9-.7 0-1.9-.9-3.1-.8-1.6 0-3 .9-3.8 2.3-1.6 2.8-.4 7 1.2 9.3.8 1.1 1.7 2.4 2.9 2.3 1.2 0 1.6-.7 3-.7s1.8.7 3 .7c1.3 0 2.1-1.1 2.8-2.3.9-1.3 1.3-2.6 1.3-2.6s-2.4-1-2.4-3.8zM14.1 5.8c.6-.8 1.1-1.9 1-3-.9 0-2.1.6-2.7 1.4-.6.7-1.1 1.8-1 2.9 1 .1 2.1-.5 2.7-1.3z" />
  </svg>
);

const GoogleIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.9h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.4z" style={{ fill: 'var(--color-google-blue)' }} />
    <path d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22z" style={{ fill: 'var(--color-google-green)' }} />
    <path d="M6.4 14c-.2-.6-.3-1.3-.3-2s.1-1.4.3-2V7.4H3.1a10 10 0 0 0 0 9.2z" style={{ fill: 'var(--color-google-yellow)' }} />
    <path d="M12 5.9c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 0 0 3.1 7.4L6.4 10C7.2 7.7 9.4 5.9 12 5.9z" style={{ fill: 'var(--color-google-red)' }} />
  </svg>
);
