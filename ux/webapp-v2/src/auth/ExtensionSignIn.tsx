import { useEffect, useRef, useState } from 'react';
import { useScreenTitle } from '../frame/screenTitle';
import { useAuth } from './AuthProvider';
import { providerName, sendEmailLink, type Provider } from './contentApi';
import { extensionIsWaiting, signInExtension } from './extensionV2';
import { isUsedOrExpired, pageParams, providerReturn, signInWithEmailLink, startProvider } from './flows';
import { errorCode, type SignedInUser } from './services';
import {
  AuthLayout,
  couldntSend,
  DoneIcon,
  EmailForm,
  ErrorMessage,
  LinkSent,
  Notice,
  ProviderButton,
  WarningIcon,
  Working,
} from './SignInParts';

type Step =
  | { name: 'working' }
  | { name: 'provider'; provider: Provider }
  | { name: 'options' }
  | { name: 'sent'; email: string }
  | { name: 'done' }
  | { name: 'notAsked' }
  | { name: 'error'; detail: string };

// The extension's auth-bridge.js listens only on a page whose query says extensionAuth=true, so every return URL keeps it.
const bridgePath = '/auth?extensionAuth=true';
const closeAfterMs = 2000;

const askedProvider = (): Provider | null => {
  const provider = pageParams().get('provider');
  return provider === 'google' || provider === 'apple' ? provider : null;
};

// Extension v2 names each sign-in it asks for, and is answered directly. Version 1.2.13 doesn't, and has the bridge.
const askedState = () => pageParams().get('state');

const asksAnotherAccount = () => pageParams().get('account') === 'another';

export function ExtensionSignIn() {
  useScreenTitle('Sign in to the extension');
  const { status, user, services } = useAuth();
  const [step, setStep] = useState<Step>({ name: 'working' });
  const [busy, setBusy] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const started = useRef(false);
  const [state] = useState(askedState);
  const returnPath = state ? `${bridgePath}&state=${encodeURIComponent(state)}` : bridgePath;

  useEffect(() => {
    if (status === 'restoring' || started.current) return;
    started.current = true;

    const handOver = async (signedIn: SignedInUser) => {
      try {
        const token = await signedIn.idToken(true);
        if (!state) services.sendToExtension({ type: 'AUTH_SUCCESS', token });
        else if (!(await signInExtension(state, token))) throw new Error('The extension didn’t accept this sign-in.');
        setStep({ name: 'done' });
        setTimeout(() => services.closeTab(), closeAfterMs);
      } catch (failure) {
        const message = failure instanceof Error ? failure.message : 'Failed to prepare extension authentication';
        if (!state) services.sendToExtension({ type: 'AUTH_ERROR', error: message });
        setStep({ name: 'error', detail: message });
      }
    };

    void (async () => {
      try {
        // An emailed link works once, and the browser that asked for it may be another.
        if (state && !(await extensionIsWaiting(state))) {
          setStep({ name: 'notAsked' });
          return;
        }
        const back = providerReturn();
        if (back && 'failed' in back) {
          const detail = back.failed === 'unasked' ? 'Sign-in didn’t finish.' : `${providerName[back.failed]} sign-in didn’t finish.`;
          setStep({ name: 'error', detail });
          return;
        }
        if (back) {
          await handOver(await services.extensionFirebase().signInWithCustomToken(back.token));
          return;
        }
        if (services.firebase.isEmailLink(window.location.href)) {
          const email = pageParams().get('email');
          if (!email) {
            setStep({ name: 'error', detail: 'The link has no email address. Request a new one from the extension.' });
            return;
          }
          await handOver(await signInWithEmailLink(services.extensionFirebase(), email, window.location.href));
          return;
        }
        if (user && !asksAnotherAccount()) {
          await handOver(user);
          return;
        }
        const provider = askedProvider();
        setStep(provider ? { name: 'provider', provider } : { name: 'options' });
      } catch (failure) {
        const detail = isUsedOrExpired(errorCode(failure))
          ? 'This sign-in link has expired or already been used.'
          : 'Sign-in failed.';
        setStep({ name: 'error', detail });
      }
    })();
  }, [status, user, services, state]);

  const signInWith = (provider: Provider) => startProvider(services, provider, returnPath);

  const emailLinkTo = (email: string) =>
    sendEmailLink(email, `${window.location.origin}${returnPath}&email=${encodeURIComponent(email)}`);

  const sendLink = async (email: string) => {
    setBusy(true);
    setSendError(null);
    try {
      await emailLinkTo(email);
      setStep({ name: 'sent', email });
    } catch {
      setSendError(couldntSend);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout badge="Chrome extension" footer={step.name === 'options'}>
      {step.name === 'working' && (
        <Working title="Signing you in to the extension…">
          <p className="ml-signin-text">Keep this tab open for a moment.</p>
        </Working>
      )}

      {step.name === 'provider' && (
        <div className="ml-signin-stack ml-signin-center">
          <h1>Sign in to the extension</h1>
          <p className="ml-signin-text">
            The extension opened this tab so you can sign in with {providerName[step.provider]}. When you’re done, it
            closes by itself.
          </p>
          <ProviderButton provider={step.provider} onClick={() => signInWith(step.provider)} />
        </div>
      )}

      {step.name === 'options' && (
        <>
          <div className="ml-signin-heading">
            <h1>Sign in to the extension</h1>
          </div>
          {sendError && <ErrorMessage>{sendError}</ErrorMessage>}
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
          {state && <p className="ml-signin-hint">New here? Signing in creates your account. No password needed.</p>}
        </>
      )}

      {step.name === 'sent' && (
        <LinkSent email={step.email} onResend={() => emailLinkTo(step.email)} onBack={() => setStep({ name: 'options' })} />
      )}

      {step.name === 'done' && (
        <Notice tone="done" icon={<DoneIcon />} title="You’re signed in to the extension">
          <p className="ml-signin-text">
            This tab closes by itself. If it stays open, close it and go back to the page you were saving from.
          </p>
          <a className="ml-signin-link-button" href="/">
            Open Memory Lab on the web
          </a>
        </Notice>
      )}

      {step.name === 'notAsked' && (
        <Notice tone="danger" icon={<WarningIcon />} title="The extension isn’t waiting for this sign-in">
          <p className="ml-signin-text">
            If you asked for it in another browser or Chrome profile, open this link there. If that was more than an hour
            ago, sign in again from the extension.
          </p>
        </Notice>
      )}

      {step.name === 'error' && (
        <Notice tone="danger" icon={<WarningIcon />} title="We couldn’t sign you in">
          <p className="ml-signin-text">
            The link may have expired or already been used. Close this tab and sign in again from the extension.
          </p>
          <p className="ml-signin-detail">{step.detail}</p>
        </Notice>
      )}
    </AuthLayout>
  );
}
