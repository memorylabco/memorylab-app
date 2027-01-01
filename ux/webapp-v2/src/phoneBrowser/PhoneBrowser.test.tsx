import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeContentApi } from '../test/fakeContentApi';
import { FakeFirebase } from '../test/fakeFirebase';
import { closeApps, currentPath, findApp, openApp } from '../test/renderApp';

const phones = {
  'Safari on an iPhone':
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  'Chrome on an iPhone':
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0.7339.39 Mobile/15E148 Safari/604.1',
  'Chrome on an Android phone':
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
  'Firefox on an Android phone': 'Mozilla/5.0 (Android 15; Mobile; rv:142.0) Gecko/142.0 Firefox/142.0',
};
const iPhone = phones['Safari on an iPhone'];

const tabletsAndComputers = {
  'Safari on an iPad': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15',
  'Safari on an iPad asking for mobile sites':
    'Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  'Chrome on an Android tablet':
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
  'Firefox on an Android tablet': 'Mozilla/5.0 (Android 15; Tablet; rv:142.0) Gecko/142.0 Firefox/142.0',
  'Chrome on Windows': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
};

const openedOn = (userAgent: string) => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent);
const signedIn = () => new FakeFirebase({ signedInAs: 'ada@example.com', restoredBeforeSubscribing: true });

const message = 'Memory Lab works best in the phone app';
const findMessage = () => screen.findByRole('heading', { name: message });
const queryMessage = () => screen.queryByRole('heading', { name: message });
const carryOn = () => userEvent.click(screen.getByRole('button', { name: 'Carry on in the browser' }));

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  closeApps();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('opening Memory Lab in a phone’s browser', () => {
  it.each(Object.entries(phones))('says it works best in the phone app, in %s', async (_, userAgent) => {
    openedOn(userAgent);
    const { painted } = openApp('/', signedIn());

    expect(await findMessage()).toBeInTheDocument();
    expect(screen.getByText(/coming to the App Store and Google Play/)).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(painted.app).toBe(false);
  });

  it.each(Object.entries(tabletsAndComputers))('opens as usual in a narrow window of %s', async (_, userAgent) => {
    openedOn(userAgent);
    vi.stubGlobal('innerWidth', 375);
    openApp('/', signedIn());

    expect(await findApp()).toBeInTheDocument();
    expect(queryMessage()).not.toBeInTheDocument();
  });

  it('carries on to the address asked for, and doesn’t say it again in that browser', async () => {
    openedOn(iPhone);
    const first = openApp('/decks/3', signedIn());
    await findMessage();

    await carryOn();

    expect(await findApp()).toBeInTheDocument();
    expect(currentPath()).toBe('/decks/3');
    first.close();

    openApp('/', signedIn());
    expect(await findApp()).toBeInTheDocument();
    expect(queryMessage()).not.toBeInTheDocument();
  });

  it('says it again on the next visit when nobody carried on', async () => {
    openedOn(iPhone);
    const first = openApp('/', signedIn());
    await findMessage();
    first.close();

    openApp('/', signedIn());

    expect(await findMessage()).toBeInTheDocument();
  });

  it('carries on in a browser that keeps nothing', async () => {
    openedOn(iPhone);
    const blocked = () => {
      throw new DOMException('Blocked', 'SecurityError');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
    openApp('/', signedIn());
    await findMessage();

    await carryOn();

    expect(await findApp()).toBeInTheDocument();
  });
});

describe('signing in on a phone', () => {
  beforeEach(() => {
    openedOn(iPhone);
  });

  it('asks a signed-out person to sign in first', async () => {
    openApp('/notes', new FakeFirebase());

    expect(await screen.findByRole('heading', { name: 'Sign in to Memory Lab' })).toBeInTheDocument();
    expect(queryMessage()).not.toBeInTheDocument();
  });

  it('signs in from an emailed link before it says anything', async () => {
    const firebase = new FakeFirebase();
    fakeContentApi(firebase);
    localStorage.setItem('emailForSignIn', 'ada@example.com');

    openApp(firebase.issueEmailLink('ada@example.com', `${window.location.origin}/login`), firebase);

    expect(await findMessage()).toBeInTheDocument();
    expect(firebase.signedIn).toBe('ada@example.com');
  });

  it.each(['Google', 'Apple'])('signs in on the way back from %s before it says anything', async (provider) => {
    const firebase = new FakeFirebase();
    const first = openApp('/login', firebase);
    await userEvent.click(await screen.findByRole('button', { name: `Continue with ${provider}` }));
    const returnUrl = new URL(new URL(first.browser.left[0]!).searchParams.get('state')!);
    first.close();

    openApp(`${returnUrl}#customToken=${encodeURIComponent(firebase.issueCustomToken('ada@example.com'))}`, firebase);

    expect(await findMessage()).toBeInTheDocument();
    expect(firebase.signedIn).toBe('ada@example.com');
  });

  it('goes back to the connector from its link without the message', async () => {
    vi.stubEnv('VITE_CONTENT_API_URL', 'https://sync.memorylab.co/api');
    const page = 'https://sync.memorylab.co/api/oauth/sign-in/AAAAAAAA_AAAAAAA-AAAAA';
    const firebase = new FakeFirebase({ signedInAs: 'ada@example.com' });
    const link = new URL(firebase.issueEmailLink('ada@example.com', `${window.location.origin}/login`));
    link.searchParams.set('continueUrl', page);

    const { browser } = openApp(link.toString(), firebase);

    await vi.waitFor(() => expect(browser.left).toEqual([`${page}?oobCode=${link.searchParams.get('oobCode')}`]));
    expect(queryMessage()).not.toBeInTheDocument();
  });

  it('hands the extension its sign-in without the message', async () => {
    openApp('/auth?extensionAuth=true', signedIn());

    expect(await screen.findByRole('heading', { name: 'You’re signed in to the extension' })).toBeInTheDocument();
    expect(queryMessage()).not.toBeInTheDocument();
  });
});
