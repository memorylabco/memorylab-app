import { act, fireEvent, renderHook, renderRouter, screen, waitFor } from './test/router';

import { AuthProvider, useAuth } from './auth/AuthProvider';
import { saveSession } from './auth/session';
import { contentServer, network, secureStoreHolds, secureStoreReads, secureStoreWrites, user } from './test/fakes';
import { markReminderOffered } from './reminders/reminderOffered';
import { onboardedServer, signedIn } from './test/signedIn';

const { NativeModulesProxy } = jest.requireActual<{
  NativeModulesProxy: Record<string, Record<string, jest.Mock>>;
}>('expo-modules-core');

// renderRouter installs Jest's fake clock.
const anHourLater = () => jest.setSystemTime(Date.now() + 61 * 60 * 1000);

async function signInWithGoogle() {
  await markReminderOffered();
  network.server = onboardedServer();
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: 'Continue with Google' }));
  await screen.findByRole('header', { name: 'Memory Lab' });
  await screen.unmount();
  network.requests = [];
}

test('a signed-in user stays signed in across a restart', async () => {
  await signInWithGoogle();

  await renderRouter('./src/app', { initialUrl: '/' });

  expect(await screen.findByRole('header', { name: 'Memory Lab' })).toBeVisible();
  expect(network.requests.filter((r) => !r.url.pathname.includes('/sync/'))).toEqual([]);
});

test('a restart with no network keeps an expired session signed in', async () => {
  await signInWithGoogle();
  anHourLater();
  network.offline = true;

  await renderRouter('./src/app', { initialUrl: '/' });

  await waitFor(() => expect(network.requests.some((r) => r.url.pathname.endsWith('/authenticate/refresh'))).toBe(true));
  expect(await screen.findByRole('header', { name: 'Memory Lab' })).toBeVisible();
  expect(secureStoreHolds('firebase-refresh-1')).toBe(true);
});

test('a restart whose refresh token is rejected signs the user out', async () => {
  await signInWithGoogle();
  anHourLater();
  network.validRefreshToken = 'revoked';

  await renderRouter('./src/app', { initialUrl: '/' });

  expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeVisible();
  const refresh = network.requests.find((r) => r.url.pathname.endsWith('/authenticate/refresh'));
  expect(refresh?.body).toEqual({ refreshToken: 'firebase-refresh-1' });
  expect(secureStoreHolds('firebase-refresh-1')).toBe(false);
  expect(secureStoreHolds('firebase-id-1')).toBe(false);
});

test('an authorized request refreshes an expired ID token, sends it as X-USER-AUTH and stores the new tokens', async () => {
  await signInWithGoogle();
  anHourLater();
  network.server = contentServer();
  const { result } = await renderHook(useAuth, { wrapper: AuthProvider });
  await waitFor(() => expect(result.current.status).toBe('signedIn'));

  const response = await act(() =>
    result.current.authorizedFetch('/sync/pull', {
      method: 'POST',
      headers: new Headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ batchSize: 50 }),
    }),
  );

  expect(response.status).toBe(200);
  const pull = network.requests.find((r) => r.url.pathname.endsWith('/sync/pull'));
  expect(pull?.headers['x-user-auth']).toBe('firebase-id-2');
  expect(pull?.body).toEqual({ batchSize: 50 });
  expect(secureStoreHolds('firebase-refresh-2')).toBe(true);
  expect(secureStoreHolds('firebase-refresh-1')).toBe(false);
});

test('the splash stays up until the stored session has been read', async () => {
  const splash = NativeModulesProxy.ExpoSplashScreen;
  splash.hide.mockClear();
  await signedIn();
  let release = () => {};
  secureStoreReads.held = new Promise((resolve) => {
    release = resolve;
  });

  await renderRouter('./src/app');
  await act(() => jest.runOnlyPendingTimersAsync());

  expect(splash.hide).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Continue with Google' })).toBeNull();

  await act(async () => release());

  expect(await screen.findByRole('header', { name: 'Memory Lab' })).toBeVisible();
  expect(splash.hide).toHaveBeenCalled();
});

test('a session that cannot be read says so and can be read again', async () => {
  await signedIn();
  secureStoreReads.fail = true;

  await renderRouter('./src/app');

  expect(await screen.findByRole('alert')).toHaveTextContent(/couldn't read your sign-in/i);
  secureStoreReads.fail = false;
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));

  expect(await screen.findByRole('header', { name: 'Memory Lab' })).toBeVisible();
});

function holdNetwork() {
  let release = () => {};
  network.held = new Promise((resolve) => {
    release = resolve;
  });
  return async () => {
    network.held = undefined;
    await act(async () => release());
  };
}

test('a refresh that finishes after sign-out leaves the phone signed out', async () => {
  await saveSession({ user, idToken: 'firebase-id-0', refreshToken: 'firebase-refresh-1', expiresAt: Date.now() - 1000 });
  const release = holdNetwork();
  const { result } = await renderHook(useAuth, { wrapper: AuthProvider });
  await waitFor(() => expect(network.requests.some((r) => r.url.pathname.endsWith('/authenticate/refresh'))).toBe(true));

  await act(() => result.current.signOut());
  await release();

  await waitFor(() => expect(network.validRefreshToken).toBe('firebase-refresh-2'));
  expect(result.current.status).toBe('signedOut');
  expect(secureStoreHolds('firebase-refresh-2')).toBe(false);
});

test('a request rejected after the user switches account is not sent again as the new account', async () => {
  const previous = { ...user, id: 'uid-previous' };
  await saveSession({ user: previous, idToken: 'rejected-id', refreshToken: 'previous-refresh', expiresAt: Date.now() + 60 * 60 * 1000 });
  const { result } = await renderHook(useAuth, { wrapper: AuthProvider });
  await waitFor(() => expect(result.current.status).toBe('signedIn'));
  const release = holdNetwork();
  const deleting = result.current.authorizedFetch('/account/delete', { method: 'POST' });

  await act(() => result.current.signOut());
  network.held = undefined;
  await act(() => result.current.signInWithGoogle());
  await release();

  expect((await deleting).status).toBe(401);
  const deletes = network.requests.filter((r) => r.url.pathname.endsWith('/account/delete'));
  expect(deletes.map((r) => r.headers['x-user-auth'])).toEqual(['rejected-id']);
  expect(result.current.user?.id).toBe(user.id);
});

test('a refresh that finishes while sign-out is clearing the tokens leaves the phone signed out', async () => {
  await saveSession({ user, idToken: 'firebase-id-0', refreshToken: 'firebase-refresh-1', expiresAt: Date.now() - 1000 });
  const releaseNetwork = holdNetwork();
  const { result } = await renderHook(useAuth, { wrapper: AuthProvider });
  await waitFor(() => expect(network.requests.some((r) => r.url.pathname.endsWith('/authenticate/refresh'))).toBe(true));
  let releaseWrites = () => {};
  secureStoreWrites.held = new Promise((resolve) => {
    releaseWrites = resolve;
  });

  let signingOut: Promise<void> = Promise.resolve();
  await act(async () => {
    signingOut = result.current.signOut();
  });
  await releaseNetwork();
  await waitFor(() => expect(network.validRefreshToken).toBe('firebase-refresh-2'));
  secureStoreWrites.held = undefined;
  await act(async () => {
    releaseWrites();
    await signingOut;
  });

  await waitFor(() => expect(result.current.status).toBe('signedOut'));
  await act(() => jest.runOnlyPendingTimersAsync());
  expect(result.current.status).toBe('signedOut');
  expect(secureStoreHolds('firebase-refresh-2')).toBe(false);
  expect(secureStoreHolds('firebase-refresh-1')).toBe(false);
});
