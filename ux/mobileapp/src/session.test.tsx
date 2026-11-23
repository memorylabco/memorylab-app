import { act, fireEvent, renderHook, renderRouter, screen, waitFor } from 'expo-router/testing-library';

import { AuthProvider, useAuth } from './auth/AuthProvider';
import { network, secureStoreHolds, secureStoreReads } from './test/fakes';
import { signedIn } from './test/signedIn';

const { NativeModulesProxy } = jest.requireActual<{
  NativeModulesProxy: Record<string, Record<string, jest.Mock>>;
}>('expo-modules-core');

// renderRouter installs Jest's fake clock.
const anHourLater = () => jest.setSystemTime(Date.now() + 61 * 60 * 1000);

async function signInWithGoogle() {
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
  expect(network.requests).toEqual([]);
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
