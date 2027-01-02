import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { Button } from '../components/Button';
import { useScreenTitle } from '../frame/screenTitle';
import { useAuth } from './AuthProvider';
import { providerName, sendEmailLink, type Provider } from './contentApi';
import { isUsedOrExpired, pageParams, providerReturn, signInWithEmailLink, startProvider } from './flows';
import { accountDeleted, forgetReturn, pendingEmail, rememberReturn, returnPath } from './remembered';
import type { ReturnState } from './RequireSignIn';
import { errorCode } from './services';
import { AuthLayout, ClockIcon, couldntSend, EmailForm, ErrorMessage, LinkSent, Notice, ProviderButton, Working } from './SignInParts';

type Step = { name: 'start' } | { name: 'sent'; email: string } | { name: 'confirmEmail' } | { name: 'expired' } | { name: 'completing' };

const didntFinish = (provider: Provider | 'unasked') =>
  provider === 'unasked' ? 'Sign-in didn’t finish. Try again.' : `${providerName[provider]} sign-in didn’t finish. Try again.`;

// v1's links from the extension can land here, through a custom action handler that names the continue URL.
function extensionLinkTarget() {
  try {
    const continueUrl = new URL(pageParams().get('continueUrl') ?? '');
    if (continueUrl.searchParams.get('extensionAuth') !== 'true') return null;
    const target = new URL('/auth', window.location.origin);
    target.search = pageParams().toString();
    target.searchParams.set('extensionAuth', 'true');
    const email = continueUrl.searchParams.get('email');
    if (email) target.searchParams.set('email', email);
    const state = continueUrl.searchParams.get('state');
    if (state) target.searchParams.set('state', state);
    return target.toString();
  } catch {
    return null;
  }
}

// Firebase opens the Claude and ChatGPT connector's sign-in links here, not at the connector's page that sent them.
function connectorLinkTarget(link: string) {
  const connectorPage = `${import.meta.env.VITE_CONTENT_API_URL}/oauth/sign-in/`;
  const params = new URL(link).searchParams;
  const code = params.get('oobCode');
  const continueUrl = params.get('continueUrl');
  // The code signs the person in, so any other site that got it could take over their account.
  if (!code || !continueUrl?.startsWith(connectorPage) || !/^[A-Za-z0-9_-]+$/.test(continueUrl.slice(connectorPage.length))) return null;
  return `${continueUrl}?oobCode=${encodeURIComponent(code)}`;
}

export function SignIn() {
  useScreenTitle('Sign in');
  const { status, services } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as ReturnState | null)?.from;
  const [link] = useState(() => (services.firebase.isEmailLink(window.location.href) ? window.location.href : null));
  const [step, setStep] = useState<Step>(() =>
    link || window.location.hash.includes('customToken') ? { name: 'completing' } : { name: 'start' },
  );
  const [error, setError] = useState<string | null>(null);
  const [deleted] = useState(accountDeleted.get);
  useEffect(() => accountDeleted.forget(), []);
  const [busy, setBusy] = useState(false);
  const handled = useRef(false);

  const finish = useCallback(() => {
    const to = returnPath(from);
    forgetReturn();
    navigate(to, { replace: true });
  }, [navigate, from]);
  const clearUrl = useCallback(() => navigate('/login', { replace: true, state: location.state }), [navigate, location.state]);

  const redeem = useCallback(
    async (email: string, url: string) => {
      setStep({ name: 'completing' });
      setError(null);
      try {
        await signInWithEmailLink(services.firebase, email, url);
        pendingEmail.clear();
        finish();
      } catch (failure) {
        const code = errorCode(failure);
        if (isUsedOrExpired(code)) setStep({ name: 'expired' });
        else if (code === 'auth/invalid-email') {
          setStep({ name: 'confirmEmail' });
          setError('That isn’t the address the link was sent to. Enter the one you used.');
        } else {
          setStep({ name: 'start' });
          setError('Sign-in didn’t finish. Request a new link and try again.');
        }
      }
    },
    [services, finish],
  );

  useEffect(() => {
    if (handled.current) return;
    handled.current = true;

    const connectorTarget = link && connectorLinkTarget(link);
    if (connectorTarget) {
      services.replacePage(connectorTarget);
      return;
    }

    const back = providerReturn();
    if (back) {
      clearUrl();
      if ('failed' in back) {
        setStep({ name: 'start' });
        setError(didntFinish(back.failed));
        return;
      }
      services.firebase.signInWithCustomToken(back.token).then(finish, () => {
        setStep({ name: 'start' });
        setError(didntFinish('unasked'));
      });
      return;
    }

    if (!link) return;
    const extensionTarget = extensionLinkTarget();
    if (extensionTarget) {
      services.leavePage(extensionTarget);
      return;
    }
    clearUrl();
    const email = pendingEmail.get();
    if (email) void redeem(email, link);
    else setStep({ name: 'confirmEmail' });
  }, [services, link, clearUrl, finish, redeem]);

  const signInWith = (provider: Provider) => {
    rememberReturn(from);
    startProvider(services, provider, '/login');
  };

  const sendLink = async (email: string) => {
    setBusy(true);
    setError(null);
    try {
      await sendEmailLink(email, `${window.location.origin}/login`);
      pendingEmail.set(email);
      rememberReturn(from);
      setStep({ name: 'sent', email });
    } catch {
      setError(couldntSend);
    } finally {
      setBusy(false);
    }
  };

  if (status === 'restoring') return null;
  if (status === 'signedIn' && step.name !== 'completing') return <Navigate to={returnPath(from)} replace />;

  return (
    <AuthLayout footer={step.name === 'start'}>
      {step.name === 'start' && (
        <>
          <div className="ml-signin-heading">
            <h1>Sign in to Memory Lab</h1>
            <p className="ml-signin-text">Capture notes anywhere, and revise each one just before you’d forget it.</p>
          </div>
          {deleted && (
            <p role="status" className="ml-signin-done">
              Your account and everything in it was deleted.
            </p>
          )}
          {error && <ErrorMessage>{error}</ErrorMessage>}
          <div className="ml-signin-stack">
            <ProviderButton provider="apple" onClick={() => signInWith('apple')} />
            <ProviderButton provider="google" onClick={() => signInWith('google')} />
          </div>
          <div className="ml-signin-or">
            <span />
            or
            <span />
          </div>
          <EmailForm submitLabel="Email me a sign-in link" busy={busy} onSubmit={sendLink} />
          <p className="ml-signin-hint">New here? Signing in creates your account. No password needed.</p>
        </>
      )}

      {step.name === 'sent' && (
        <LinkSent
          email={step.email}
          onResend={() => sendEmailLink(step.email, `${window.location.origin}/login`)}
          onBack={() => setStep({ name: 'start' })}
        />
      )}

      {step.name === 'confirmEmail' && link && (
        <>
          <div className="ml-signin-heading">
            <h1>Confirm your email</h1>
            <p className="ml-signin-text">You opened the sign-in link on a different browser or device. Enter the address it was sent to.</p>
          </div>
          {error && <ErrorMessage>{error}</ErrorMessage>}
          <EmailForm submitLabel="Sign in" busy={false} onSubmit={(email) => redeem(email, link)} />
        </>
      )}

      {step.name === 'expired' && (
        <>
          <Notice tone="danger" icon={<ClockIcon />} title="That link has expired">
            <p className="ml-signin-text">Each sign-in link works once, for a limited time. Send yourself a new one.</p>
          </Notice>
          {error && <ErrorMessage>{error}</ErrorMessage>}
          <EmailForm
            submitLabel="Send a new link"
            initialEmail={pendingEmail.get() ?? ''}
            busy={busy}
            onSubmit={sendLink}
            secondary={
              <Button className="ml-signin-wide" size="lg" variant="ghost" onClick={() => setStep({ name: 'start' })}>
                Use Apple or Google instead
              </Button>
            }
          />
        </>
      )}

      {step.name === 'completing' && <Working title="Signing you in…" />}
    </AuthLayout>
  );
}
