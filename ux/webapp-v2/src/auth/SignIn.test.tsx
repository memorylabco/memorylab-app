import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeContentApi } from '../test/fakeContentApi';
import { FakeFirebase } from '../test/fakeFirebase';
import { closeApps, currentPath, findApp, openApp } from '../test/renderApp';

const loginUrl = () => `${window.location.origin}/login`;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  closeApps();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

async function sendLink(email: string) {
  await userEvent.type(await screen.findByLabelText('Email'), email);
  await userEvent.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));
}

describe('signing in with an email link', () => {
  it('emails a link that comes back to /login, and says where it went', async () => {
    const firebase = new FakeFirebase();
    const api = fakeContentApi(firebase);
    openApp('/login', firebase);

    await sendLink('ada@example.com');

    expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeInTheDocument();
    expect(screen.getByText('ada@example.com')).toBeInTheDocument();
    expect(api.emailLinks).toEqual([{ email: 'ada@example.com', continueUrl: loginUrl() }]);
  });

  it('says so when the content API cannot send the link', async () => {
    const firebase = new FakeFirebase();
    const api = fakeContentApi(firebase);
    api.failEmailLinks = true;
    openApp('/login', firebase);

    await sendLink('ada@example.com');

    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn’t send/);
    expect(screen.queryByRole('heading', { name: 'Check your email' })).not.toBeInTheDocument();
  });

  it('signs in from the link in the same browser, registers the user with the content API, and returns to the route asked for', async () => {
    const firebase = new FakeFirebase();
    const api = fakeContentApi(firebase);
    const first = openApp('/decks/3', firebase);
    await sendLink('ada@example.com');
    await screen.findByRole('heading', { name: 'Check your email' });
    first.close();

    openApp(firebase.issueEmailLink('ada@example.com', api.emailLinks[0]!.continueUrl), firebase);

    expect(await findApp()).toBeInTheDocument();
    expect(currentPath()).toBe('/decks/3');
    expect(firebase.signedIn).toBe('ada@example.com');
    expect(api.users).toEqual(new Set(['ada@example.com']));
  });

  it('asks for the email when the link is opened on another browser or device', async () => {
    const firebase = new FakeFirebase();
    const api = fakeContentApi(firebase);
    openApp(firebase.issueEmailLink('ada@example.com', loginUrl()), firebase);

    expect(await screen.findByRole('heading', { name: 'Confirm your email' })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Email'), 'ada@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await findApp()).toBeInTheDocument();
    expect(api.users).toEqual(new Set(['ada@example.com']));
  });

  it('asks again when the email entered is not the one the link was sent to', async () => {
    const firebase = new FakeFirebase();
    fakeContentApi(firebase);
    openApp(firebase.issueEmailLink('ada@example.com', loginUrl()), firebase);

    await userEvent.type(await screen.findByLabelText('Email'), 'grace@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/isn’t the address/);
    expect(screen.getByRole('heading', { name: 'Confirm your email' })).toBeInTheDocument();
    expect(firebase.signedIn).toBeNull();
  });

  it.each([['expired'], ['used']] as const)(
    'shows that the link has expired when it is %s, and sends a new one',
    async (state) => {
      const firebase = new FakeFirebase();
      const api = fakeContentApi(firebase);
      localStorage.setItem('emailForSignIn', 'ada@example.com');
      openApp(firebase.issueEmailLink('ada@example.com', loginUrl(), state), firebase);

      expect(await screen.findByRole('heading', { name: 'That link has expired' })).toBeInTheDocument();
      expect(firebase.signedIn).toBeNull();

      await userEvent.clear(screen.getByLabelText('Email'));
      await userEvent.type(screen.getByLabelText('Email'), 'ada@example.com');
      await userEvent.click(screen.getByRole('button', { name: 'Send a new link' }));

      expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeInTheDocument();
      expect(api.emailLinks).toEqual([{ email: 'ada@example.com', continueUrl: loginUrl() }]);
    },
  );

  it('offers Apple and Google again from the link-expired screen', async () => {
    const firebase = new FakeFirebase();
    fakeContentApi(firebase);
    localStorage.setItem('emailForSignIn', 'ada@example.com');
    openApp(firebase.issueEmailLink('ada@example.com', loginUrl(), 'expired'), firebase);

    await userEvent.click(await screen.findByRole('button', { name: 'Use Apple or Google instead' }));

    expect(screen.getByRole('button', { name: 'Continue with Apple' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeInTheDocument();
  });

  it('lets the link be sent again after 30 seconds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const firebase = new FakeFirebase();
    const api = fakeContentApi(firebase);
    openApp('/login', firebase);
    await sendLink('ada@example.com');

    expect(await screen.findByRole('button', { name: /Resend in/ })).toBeDisabled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    await userEvent.click(screen.getByRole('button', { name: 'Resend link' }));

    expect(api.emailLinks).toHaveLength(2);
  });

  it('says so when a resend fails, and lets it be tried again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const firebase = new FakeFirebase();
    const api = fakeContentApi(firebase);
    openApp('/login', firebase);
    await sendLink('ada@example.com');
    await screen.findByRole('heading', { name: 'Check your email' });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });

    api.failEmailLinks = true;
    await userEvent.click(screen.getByRole('button', { name: 'Resend link' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn’t send/);
    expect(screen.getByRole('button', { name: 'Resend link' })).toBeEnabled();
  });

  it('sends one link however often Resend is pressed while it is sending', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const firebase = new FakeFirebase();
    const api = fakeContentApi(firebase);
    openApp('/login', firebase);
    await sendLink('ada@example.com');
    await screen.findByRole('heading', { name: 'Check your email' });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });

    const release = api.holdEmailLinks();
    const resend = screen.getByRole('button', { name: 'Resend link' });
    await userEvent.click(resend);
    await userEvent.click(resend);
    release();

    expect(await screen.findByRole('button', { name: /Resend in/ })).toBeDisabled();
    expect(api.emailLinks).toHaveLength(2);
  });

  it.each([
    ['1.2.13', null],
    ['v2', 's1'],
  ])('carries a link extension %s sent, opened at /login, on to /auth', async (_version, state) => {
    const firebase = new FakeFirebase();
    fakeContentApi(firebase);
    const extensionContinue = `${window.location.origin}/auth?extensionAuth=true${state ? `&state=${state}` : ''}&email=${encodeURIComponent('ada@example.com')}`;
    // A link through a custom action handler names the continue URL instead of landing on it.
    const link = new URL(firebase.issueEmailLink('ada@example.com', loginUrl()));
    link.searchParams.set('continueUrl', extensionContinue);
    const app = openApp(link.toString(), firebase);

    await vi.waitFor(() => expect(app.browser.left).toHaveLength(1));
    const target = new URL(app.browser.left[0]!);
    expect(target.origin + target.pathname).toBe(`${window.location.origin}/auth`);
    expect(target.searchParams.get('extensionAuth')).toBe('true');
    expect(target.searchParams.get('state')).toBe(state);
    expect(target.searchParams.get('email')).toBe('ada@example.com');
    expect(firebase.isEmailLink(target.toString())).toBe(true);
    expect(firebase.signedIn).toBeNull();
  });
});

describe('opening a link the Claude and ChatGPT connector sent', () => {
  const id = 'AAAAAAAA_AAAAAAA-AAAAA';

  // Firebase opens every link at the web app's /login, and names the page it was sent for.
  function linkFor(firebase: FakeFirebase, continueUrl: string) {
    const link = new URL(firebase.issueEmailLink('ada@example.com', loginUrl()));
    link.searchParams.set('continueUrl', continueUrl);
    return link;
  }

  describe.each([
    { site: 'production', host: 'sync.memorylab.co', otherHost: 'sync.staging.memorylab.co' },
    { site: 'staging', host: 'sync.staging.memorylab.co', otherHost: 'sync.memorylab.co' },
  ])('on $site', ({ host, otherHost }) => {
    const page = `https://${host}/api/oauth/sign-in/`;

    beforeEach(() => {
      vi.stubEnv('VITE_CONTENT_API_URL', `https://${host}/api`);
    });

    it.each([
      ['signed out', undefined],
      ['already signed in to the web app', 'grace@example.com'],
    ])('goes back to the connector with its code when %s', async (_, signedInAs) => {
      const firebase = new FakeFirebase({ signedInAs });
      const api = fakeContentApi(firebase);
      localStorage.setItem('emailForSignIn', 'ada@example.com');
      const link = linkFor(firebase, page + id);
      const app = openApp(link.toString(), firebase);

      await vi.waitFor(() => expect(app.browser.left).toEqual([`${page}${id}?oobCode=${link.searchParams.get('oobCode')}`]));
      expect(firebase.signedIn).toBe(signedInAs ?? null);
      expect(api.users).toEqual(new Set());
      expect(app.painted.app).toBe(false);
    });

    it.each([
      `https://${host}.evil.example/api/oauth/sign-in/${id}`,
      `https://evil.${host}/api/oauth/sign-in/${id}`,
      `https://${host}@evil.example/api/oauth/sign-in/${id}`,
      `https://ada:secret@${host}/api/oauth/sign-in/${id}`,
      `https://${host}:8443/api/oauth/sign-in/${id}`,
      `http://${host}/api/oauth/sign-in/${id}`,
      `//${host}/api/oauth/sign-in/${id}`,
      `https://${otherHost}/api/oauth/sign-in/${id}`,
      `https://${host}/api/oauth/sign-in-other/${id}`,
      `https://${host}/elsewhere/api/oauth/sign-in/${id}`,
      `https://${host}/api/oauth/sign-in/`,
      `https://${host}/api/oauth/sign-in/../../health`,
      `https://${host}/api/oauth/sign-in/%2e%2e/%2e%2e/health`,
      `https://${host}/api/oauth/sign-in/..%2f..%2fhealth`,
      `https://${host}/api/oauth/sign-in/..\\..\\health`,
      `https://${host}/api/oauth/sign-in/${id}%2Fhealth`,
      `https://${host}/api/oauth/sign-in/${id}/health`,
      `https://${host}/api/oauth/sign-in/${id}/`,
      `https://${host}/api/oauth/sign-in/${id}?next=1`,
      `https://${host}/api/oauth/sign-in/${id}#next`,
      `https://${host}/api/oauth/sign-in/${id}\n`,
      `https://${host}/api/oauth/sign-in/${id}é`,
    ])('keeps the code from %j, and asks for the email', async (continueUrl) => {
      const firebase = new FakeFirebase();
      fakeContentApi(firebase);
      const app = openApp(linkFor(firebase, continueUrl).toString(), firebase);

      expect(await screen.findByRole('heading', { name: 'Confirm your email' })).toBeInTheDocument();
      expect(app.browser.left).toEqual([]);
    });

    it('keeps the code of a link that is not for signing in', async () => {
      const firebase = new FakeFirebase();
      fakeContentApi(firebase);
      const link = linkFor(firebase, page + id);
      link.searchParams.set('mode', 'resetPassword');
      const app = openApp(link.toString(), firebase);

      expect(await screen.findByRole('heading', { name: 'Sign in to Memory Lab' })).toBeInTheDocument();
      expect(app.browser.left).toEqual([]);
    });
  });
});
