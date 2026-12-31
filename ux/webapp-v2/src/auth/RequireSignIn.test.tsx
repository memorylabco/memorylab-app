import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fakeContentApi } from '../test/fakeContentApi';
import { FakeFirebase } from '../test/fakeFirebase';
import { closeApps, currentPath, findApp, openApp, queryApp } from '../test/renderApp';
import { contentApiUrl } from './config';

const signInHeading = 'Sign in to Memory Lab';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(closeApps);

describe('signing in is required', () => {
  it('shows neither the app nor the sign-in page while Firebase restores the session, then keeps the user where they were', async () => {
    const firebase = new FakeFirebase({ signedInAs: 'ada@example.com', restoreNow: false });
    fakeContentApi(firebase);
    const app = openApp('/decks/7?view=cards', firebase);
    await act(async () => {});

    expect(queryApp()).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: signInHeading })).not.toBeInTheDocument();

    act(() => firebase.restore());

    expect(await findApp()).toBeInTheDocument();
    expect(currentPath()).toBe('/decks/7?view=cards');
    expect(app.painted.app).toBe(true);
  });

  it('sends a signed-out user to /login without painting a frame of the app', async () => {
    const firebase = new FakeFirebase({ restoreNow: false });
    fakeContentApi(firebase);
    const app = openApp('/decks/7', firebase);
    await act(async () => {});
    act(() => firebase.restore());

    expect(await screen.findByRole('heading', { name: signInHeading })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/login');
    expect(app.painted.app).toBe(false);
  });

  // The gallery's code loads while the test waits, which can be slow on a busy machine.
  it('leaves the component gallery open to a signed-out visitor', { timeout: 20_000 }, async () => {
    const firebase = new FakeFirebase();
    fakeContentApi(firebase);
    openApp('/gallery', firebase);

    expect(await screen.findByRole('heading', { name: 'Components' }, { timeout: 15_000 })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/gallery');
  });

  it('sends a signed-in user who opens /login on to the app', async () => {
    const firebase = new FakeFirebase({ signedInAs: 'ada@example.com' });
    fakeContentApi(firebase);
    openApp('/login', firebase);

    expect(await findApp()).toBeInTheDocument();
    expect(window.location.pathname).toBe('/');
  });

  it.each([
    ['Google', 'google'],
    ['Apple', 'apple'],
  ])('returns to the route asked for after signing in with %s through the content API', async (name, provider) => {
    const firebase = new FakeFirebase();
    fakeContentApi(firebase);
    const first = openApp('/decks/7?view=cards', firebase);
    await userEvent.click(await screen.findByRole('button', { name: `Continue with ${name}` }));

    const start = new URL(first.browser.left[0]!);
    expect(start.origin + start.pathname).toBe(`${contentApiUrl}/${provider}/authenticate/start`);
    const returnUrl = new URL(start.searchParams.get('state')!);
    expect(returnUrl.origin + returnUrl.pathname).toBe(`${window.location.origin}/login`);
    first.close();

    // The content API's callback sends the browser back to the state URL with a Firebase custom token.
    const callback = `${returnUrl}#customToken=${encodeURIComponent(firebase.issueCustomToken('ada@example.com'))}`;
    const back = openApp(callback, firebase);

    expect(await findApp()).toBeInTheDocument();
    expect(currentPath()).toBe('/decks/7?view=cards');
    expect(firebase.signedIn).toBe('ada@example.com');
    expect(back.browser.left).toEqual([]);
  });

  it('keeps the route asked for when a Google sign-in fails and is tried again', async () => {
    const firebase = new FakeFirebase();
    fakeContentApi(firebase);
    const first = openApp('/decks/7', firebase);
    await userEvent.click(await screen.findByRole('button', { name: 'Continue with Google' }));
    const firstReturn = new URL(first.browser.left[0]!).searchParams.get('state')!;
    first.close();

    const failed = openApp(`${firstReturn}?googleError=true`, firebase);
    await screen.findByRole('alert');
    await userEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
    const retryReturn = new URL(failed.browser.left[0]!).searchParams.get('state')!;
    failed.close();

    openApp(`${retryReturn}#customToken=${encodeURIComponent(firebase.issueCustomToken('ada@example.com'))}`, firebase);

    expect(await findApp()).toBeInTheDocument();
    expect(currentPath()).toBe('/decks/7');
  });

  it('refuses a returned token that this tab did not ask for', async () => {
    const firebase = new FakeFirebase();
    fakeContentApi(firebase);
    sessionStorage.setItem('oauthNonce', 'ours');
    const token = encodeURIComponent(firebase.issueCustomToken('mallory@example.com'));
    openApp(`/login?nonce=theirs#customToken=${token}`, firebase);

    expect(await screen.findByRole('alert')).toHaveTextContent(/didn’t finish/);
    expect(firebase.signedIn).toBeNull();
  });

  it.each([
    ['Google', 'googleError'],
    ['Apple', 'appleError'],
  ])('says so when %s sign-in comes back with an error', async (name, param) => {
    const firebase = new FakeFirebase();
    fakeContentApi(firebase);
    sessionStorage.setItem('oauthNonce', 'n1');
    // The content API appends its error to the state URL with a second "?".
    openApp(`/login?nonce=n1?${param}=true`, firebase);

    expect(await screen.findByRole('alert')).toHaveTextContent(`${name} sign-in didn’t finish`);
    expect(screen.getByRole('heading', { name: signInHeading })).toBeInTheDocument();
    await waitFor(() => expect(firebase.signedIn).toBeNull());
  });
});
