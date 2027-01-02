import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { fakeContentApi } from '../test/fakeContentApi';
import { FakeFirebase } from '../test/fakeFirebase';
import { closeApps, openApp } from '../test/renderApp';
import { contentApiUrl } from './config';

// A copy of the extension's own content script, run as Chrome runs it on memorylab.co.
const bridgeSource = readFileSync(resolve(__dirname, '__fixtures__/auth-bridge.js'), 'utf8');

type ToBackground = { type: string; token?: string; error?: string };

function injectAuthBridge() {
  const toBackground: ToBackground[] = [];
  const chrome = {
    runtime: {
      sendMessage: async (message: ToBackground) => {
        toBackground.push(message);
      },
    },
  };
  new Function('chrome', bridgeSource)(chrome);
  return toBackground;
}

const jsdomPostMessage = window.postMessage;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  // jsdom delivers no event.origin. A browser delivers the sender's origin, and drops a message whose targetOrigin isn't the page's.
  window.postMessage = ((message: unknown, options?: string | WindowPostMessageOptions) => {
    const targetOrigin = typeof options === 'string' ? options : (options?.targetOrigin ?? '/');
    if (targetOrigin !== '*' && new URL(targetOrigin, window.location.href).origin !== window.location.origin) return;
    const data = structuredClone(message);
    setTimeout(() => window.dispatchEvent(new MessageEvent('message', { data, origin: window.location.origin })));
  }) as typeof window.postMessage;
});

afterEach(() => {
  closeApps();
  window.postMessage = jsdomPostMessage;
});

const signedInHeading = 'You’re signed in to the extension';

function expectSignedInAs(toBackground: ToBackground[], firebase: FakeFirebase, email: string) {
  expect(toBackground).toEqual([{ type: 'AUTH_SUCCESS', token: expect.any(String) }]);
  expect(firebase.verifyIdToken(toBackground[0]!.token!)?.email).toBe(email);
}

describe('/auth signs the Chrome extension in', () => {
  it('hands a signed-in user’s Firebase ID token to the extension’s bridge, then closes the tab', async () => {
    const firebase = new FakeFirebase({ signedInAs: 'ada@example.com' });
    fakeContentApi(firebase);
    const app = openApp('/auth?extensionAuth=true', firebase);
    const toBackground = injectAuthBridge();

    expect(await screen.findByRole('heading', { name: signedInHeading })).toBeInTheDocument();
    await waitFor(() => expectSignedInAs(toBackground, firebase, 'ada@example.com'));
    await waitFor(() => expect(app.browser.closed).toBe(true), { timeout: 3000 });
    expect(firebase.signedIn).toBe('ada@example.com');
  });

  it('reaches a bridge that loads after the page has posted, once', async () => {
    const firebase = new FakeFirebase({ signedInAs: 'ada@example.com' });
    fakeContentApi(firebase);
    openApp('/auth?extensionAuth=true', firebase);
    expect(await screen.findByRole('heading', { name: signedInHeading })).toBeInTheDocument();
    await new Promise((settle) => setTimeout(settle, 20));

    const toBackground = injectAuthBridge();

    await waitFor(() => expectSignedInAs(toBackground, firebase, 'ada@example.com'));
    await new Promise((settle) => setTimeout(settle, 20));
    expect(toBackground).toHaveLength(1);
  });

  it('posts nothing until the bridge announces itself, so a bridge loading mid-delivery can’t hear it twice', async () => {
    const firebase = new FakeFirebase({ signedInAs: 'ada@example.com' });
    fakeContentApi(firebase);
    const posted: unknown[] = [];
    const record = (event: MessageEvent) => posted.push(event.data);
    window.addEventListener('message', record);
    openApp('/auth?extensionAuth=true', firebase);
    expect(await screen.findByRole('heading', { name: signedInHeading })).toBeInTheDocument();
    await new Promise((settle) => setTimeout(settle, 20));
    expect(posted).toEqual([]);

    const toBackground = injectAuthBridge();

    await waitFor(() => expectSignedInAs(toBackground, firebase, 'ada@example.com'));
    await new Promise((settle) => setTimeout(settle, 20));
    window.removeEventListener('message', record);
    expect(posted).toHaveLength(1);
  });

  it.each([
    ['Google', 'google'],
    ['Apple', 'apple'],
  ])('offers %s when the extension asks for it, through the content API and back to /auth', async (name, provider) => {
    const firebase = new FakeFirebase();
    fakeContentApi(firebase);
    const first = openApp(`/auth?extensionAuth=true&provider=${provider}`, firebase);

    expect(await screen.findByRole('heading', { name: 'Sign in to the extension' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: `Continue with ${name}` }));
    const start = new URL(first.browser.left[0]!);
    expect(start.origin + start.pathname).toBe(`${contentApiUrl}/${provider}/authenticate/start`);
    const returnUrl = new URL(start.searchParams.get('state')!);
    expect(returnUrl.origin + returnUrl.pathname).toBe(`${window.location.origin}/auth`);
    expect(returnUrl.searchParams.get('extensionAuth')).toBe('true');
    first.close();

    const callback = `${returnUrl}#customToken=${encodeURIComponent(firebase.issueCustomToken('ada@example.com'))}`;
    openApp(callback, firebase);
    const toBackground = injectAuthBridge();

    expect(await screen.findByRole('heading', { name: signedInHeading })).toBeInTheDocument();
    await waitFor(() => expectSignedInAs(toBackground, firebase, 'ada@example.com'));
    expect(firebase.signedIn).toBeNull();
  });

  it('signs the extension in from the email link it sent, registering the user with the content API', async () => {
    const firebase = new FakeFirebase();
    const api = fakeContentApi(firebase);
    const continueUrl = `${window.location.origin}/auth?extensionAuth=true&email=${encodeURIComponent('ada@example.com')}`;
    const link = firebase.issueEmailLink('ada@example.com', continueUrl);
    openApp(link, firebase);
    const toBackground = injectAuthBridge();

    expect(await screen.findByRole('heading', { name: signedInHeading })).toBeInTheDocument();
    await waitFor(() => expectSignedInAs(toBackground, firebase, 'ada@example.com'));
    expect(api.users).toEqual(new Set(['ada@example.com']));
    expect(firebase.signedIn).toBeNull();
  });

  it('signs the extension in as the link’s account while the web app stays signed in as another', async () => {
    const firebase = new FakeFirebase({ signedInAs: 'ada@example.com' });
    fakeContentApi(firebase);
    const continueUrl = `${window.location.origin}/auth?extensionAuth=true&email=${encodeURIComponent('grace@example.com')}`;
    const link = firebase.issueEmailLink('grace@example.com', continueUrl);
    openApp(link, firebase);
    const toBackground = injectAuthBridge();

    expect(await screen.findByRole('heading', { name: signedInHeading })).toBeInTheDocument();
    await waitFor(() => expectSignedInAs(toBackground, firebase, 'grace@example.com'));
    expect(firebase.signedIn).toBe('ada@example.com');
  });

  it('says it couldn’t sign in when the link has expired', async () => {
    const firebase = new FakeFirebase();
    fakeContentApi(firebase);
    const continueUrl = `${window.location.origin}/auth?extensionAuth=true&email=${encodeURIComponent('ada@example.com')}`;
    const link = firebase.issueEmailLink('ada@example.com', continueUrl, 'expired');
    openApp(link, firebase);
    const toBackground = injectAuthBridge();

    expect(await screen.findByRole('heading', { name: 'We couldn’t sign you in' })).toBeInTheDocument();
    expect(toBackground.filter((message) => message.type === 'AUTH_SUCCESS')).toEqual([]);
  });

  it('says it couldn’t sign in when Google comes back with an error', async () => {
    const firebase = new FakeFirebase();
    fakeContentApi(firebase);
    sessionStorage.setItem('oauthNonce', 'n1');
    openApp('/auth?extensionAuth=true&nonce=n1?googleError=true', firebase);

    expect(await screen.findByRole('heading', { name: 'We couldn’t sign you in' })).toBeInTheDocument();
    expect(screen.getByText(/Google sign-in didn’t finish/)).toBeInTheDocument();
  });
});

const extensionId = 'abcdefghijklmnopabcdefghijklmnop';
const state = 'b5f5b7c1-6f0e-4a52-9d57-0c8f4b2b7f0e';
const asked = `/auth?extensionAuth=true&state=${state}`;

type ToExtension = { type: string; state: string; token: string };

// The page's line to extension v2, which Chrome gives a page that an installed extension lists.
function installExtension({ waiting = true, accepts = true, id: installedId = extensionId } = {}) {
  const received: ToExtension[] = [];
  vi.stubGlobal('chrome', {
    runtime: {
      sendMessage: async (id: string, message: ToExtension) => {
        if (id !== installedId) throw new Error('Could not establish connection. Receiving end does not exist.');
        if (message.type === 'IS_WAITING') return { waiting: waiting && message.state === state };
        received.push(message);
        return { signedIn: accepts };
      },
    },
  });
  return received;
}

function recordPosts() {
  const posted: unknown[] = [];
  const record = (event: MessageEvent) => posted.push(event.data);
  window.addEventListener('message', record);
  onTestFinished(() => window.removeEventListener('message', record));
  return posted;
}

describe('/auth signs extension v2 in', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_EXTENSION_ID', extensionId);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  function expectSentAs(received: ToExtension[], firebase: FakeFirebase, email: string) {
    expect(received).toEqual([{ type: 'SIGN_IN', state, token: expect.any(String) }]);
    expect(firebase.verifyIdToken(received[0]!.token)?.email).toBe(email);
  }

  it('hands a signed-in user’s ID token to the extension and to nothing else on the page, then closes the tab', async () => {
    const firebase = new FakeFirebase({ signedInAs: 'ada@example.com' });
    fakeContentApi(firebase);
    const received = installExtension();
    const posted = recordPosts();
    const app = openApp(asked, firebase);
    const toBridge = injectAuthBridge();

    expect(await screen.findByRole('heading', { name: signedInHeading })).toBeInTheDocument();
    expectSentAs(received, firebase, 'ada@example.com');
    await waitFor(() => expect(app.browser.closed).toBe(true), { timeout: 3000 });
    expect(posted).toEqual([]);
    expect(toBridge).toEqual([]);
  });

  it.each([
    ['Google', 'google'],
    ['Apple', 'apple'],
  ])('signs in through %s and back, for the same request', async (name, provider) => {
    const firebase = new FakeFirebase();
    fakeContentApi(firebase);
    const received = installExtension();
    const first = openApp(asked, firebase);
    await userEvent.click(await screen.findByRole('button', { name: `Continue with ${name}` }));
    const start = new URL(first.browser.left[0]!);
    expect(start.origin + start.pathname).toBe(`${contentApiUrl}/${provider}/authenticate/start`);
    const returnUrl = start.searchParams.get('state')!;
    first.close();

    openApp(`${returnUrl}#customToken=${encodeURIComponent(firebase.issueCustomToken('ada@example.com'))}`, firebase);

    expect(await screen.findByRole('heading', { name: signedInHeading })).toBeInTheDocument();
    expectSentAs(received, firebase, 'ada@example.com');
    expect(firebase.signedIn).toBeNull();
  });

  it('lets someone pick another account than the one the web app is signed in to, which stays signed in', async () => {
    const firebase = new FakeFirebase({ signedInAs: 'ada@example.com' });
    fakeContentApi(firebase);
    const received = installExtension();
    const first = openApp(`${asked}&account=another`, firebase);
    await userEvent.click(await screen.findByRole('button', { name: 'Continue with Google' }));
    expect(received).toEqual([]);
    const returnUrl = new URL(first.browser.left[0]!).searchParams.get('state')!;
    first.close();

    openApp(`${returnUrl}#customToken=${encodeURIComponent(firebase.issueCustomToken('bob@example.com'))}`, firebase);

    expect(await screen.findByRole('heading', { name: signedInHeading })).toBeInTheDocument();
    expectSentAs(received, firebase, 'bob@example.com');
    expect(firebase.signedIn).toBe('ada@example.com');
  });

  it('signs in from the email link it sends, for the same request', async () => {
    const firebase = new FakeFirebase();
    const api = fakeContentApi(firebase);
    const received = installExtension();
    const first = openApp(asked, firebase);
    await userEvent.type(await screen.findByLabelText('Email'), 'ada@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));
    await screen.findByRole('heading', { name: 'Check your email' });
    first.close();

    openApp(firebase.issueEmailLink('ada@example.com', api.emailLinks[0]!.continueUrl), firebase);

    expect(await screen.findByRole('heading', { name: signedInHeading })).toBeInTheDocument();
    expectSentAs(received, firebase, 'ada@example.com');
    expect(api.users).toEqual(new Set(['ada@example.com']));
  });

  it('says it couldn’t sign in when the extension refuses', async () => {
    const firebase = new FakeFirebase({ signedInAs: 'ada@example.com' });
    fakeContentApi(firebase);
    installExtension({ accepts: false });
    const app = openApp(asked, firebase);

    expect(await screen.findByRole('heading', { name: 'We couldn’t sign you in' })).toBeInTheDocument();
    expect(app.browser.closed).toBe(false);
  });

  it.each([
    ['without an extension', () => {}],
    ['with only someone else’s extension', () => installExtension({ id: 'ponmlkjihgfedcbaponmlkjihgfedcba' })],
    ['whose extension didn’t ask for it', () => installExtension({ waiting: false })],
  ])('leaves an email link unused in a browser %s', async (_where, install) => {
    const firebase = new FakeFirebase();
    const api = fakeContentApi(firebase);
    install();
    const link = firebase.issueEmailLink('ada@example.com', `${window.location.origin}${asked}&email=ada%40example.com`);
    openApp(link, firebase);

    expect(await screen.findByRole('heading', { name: 'The extension isn’t waiting for this sign-in' })).toBeInTheDocument();
    expect(api.users).toEqual(new Set());
    await expect(firebase.separate().signInWithEmailLink('ada@example.com', link)).resolves.toBeDefined();
  });

  it('answers version 1.2.13, which sends no state, through its bridge alone', async () => {
    const firebase = new FakeFirebase({ signedInAs: 'ada@example.com' });
    fakeContentApi(firebase);
    const received = installExtension();
    openApp('/auth?extensionAuth=true', firebase);
    const toBackground = injectAuthBridge();

    expect(await screen.findByRole('heading', { name: signedInHeading })).toBeInTheDocument();
    await waitFor(() => expectSignedInAs(toBackground, firebase, 'ada@example.com'));
    expect(received).toEqual([]);
  });
});
