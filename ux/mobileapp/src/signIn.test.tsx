import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';

import { apple, env, google, network, secureStoreHolds } from './test/fakes';

const home = () => screen.findByRole('header', { name: 'Memory Lab' });

test.each(['/', '/decks', '/revise', '/profile', '/capture'])('a signed-out user opening %s sees only the sign-in screen', async (url) => {
  await renderRouter('./src/app', { initialUrl: url });

  expect(await screen.findByRole('header', { name: 'Capture it once. Remember it for good.' })).toBeVisible();
  expect(screen).toHavePathname('/sign-in');
  expect(screen.queryByRole('tab', { name: 'Home' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'New note' })).toBeNull();
});

test('Google sign-in sends the Firebase ID token to authenticate and keeps the tokens in secure storage', async () => {
  await renderRouter('./src/app');

  await fireEvent.press(await screen.findByRole('button', { name: 'Continue with Google' }));

  expect(await home()).toBeVisible();
  const authenticate = network.requests.find((r) => r.url.pathname.endsWith('/authenticate'));
  expect(authenticate?.body).toEqual({ firebaseToken: 'firebase-id-1' });
  expect(google.options).toMatchObject({ webClientId: env.googleWebClientId, iosClientId: env.googleIosClientId });
  expect(secureStoreHolds('firebase-refresh-1')).toBe(true);
  expect(secureStoreHolds('firebase-id-1')).toBe(true);
});

test('a cancelled Google sign-in stays on the sign-in screen', async () => {
  google.cancels = true;
  await renderRouter('./src/app');

  await fireEvent.press(await screen.findByRole('button', { name: 'Continue with Google' }));

  await waitFor(() => expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeEnabled());
  expect(screen).toHavePathname('/sign-in');
  expect(screen.queryByRole('alert')).toBeNull();
});

test('Apple sign-in proves its nonce to Firebase and signs in', async () => {
  await renderRouter('./src/app');

  await fireEvent.press(await screen.findByRole('button', { name: 'Continue with Apple' }));

  expect(await home()).toBeVisible();
  expect(secureStoreHolds('firebase-refresh-1')).toBe(true);
});

test("Apple sign-in sends Apple's authorization code with authenticate", async () => {
  await renderRouter('./src/app');

  await fireEvent.press(await screen.findByRole('button', { name: 'Continue with Apple' }));

  expect(await home()).toBeVisible();
  const authenticate = network.requests.find((r) => r.url.pathname.endsWith('/authenticate'));
  expect(authenticate?.body).toEqual({ firebaseToken: 'firebase-id-1', appleAuthorizationCode: 'apple-authorization-code' });
});

test('the Apple button is hidden where Sign in with Apple is unavailable', async () => {
  apple.available = false;
  await renderRouter('./src/app');

  expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Continue with Apple' })).toBeNull();
});

test('a failed sign-in says so on the sign-in screen', async () => {
  network.offline = true;
  await renderRouter('./src/app');

  await fireEvent.press(await screen.findByRole('button', { name: 'Continue with Google' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(/couldn't sign you in/i);
  expect(screen).toHavePathname('/sign-in');
});

test('an email link sent from the app signs the user in when it opens the app', async () => {
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: 'Continue with email' }));
  await fireEvent.changeText(await screen.findByLabelText('Email address'), 'ada@example.com');
  await fireEvent.press(screen.getByRole('button', { name: 'Send sign-in link' }));
  expect(await screen.findByText(/we sent a sign-in link to ada@example.com/i)).toBeVisible();
  await screen.unmount();

  await renderRouter('./src/app', { initialUrl: '/email-link?oobCode=oob-code-1' });

  expect(await home()).toBeVisible();
  expect(secureStoreHolds('firebase-refresh-1')).toBe(true);
});

test('an email link opened on another device asks for the email address first', async () => {
  network.pendingEmailLinks.set('oob-code-1', 'ada@example.com');

  await renderRouter('./src/app', { initialUrl: '/email-link?oobCode=oob-code-1' });
  await fireEvent.changeText(await screen.findByLabelText('Email address'), 'ada@example.com');
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));

  expect(await home()).toBeVisible();
});

test('an email link opened with the wrong address asks for the address again', async () => {
  network.pendingEmailLinks.set('oob-code-1', 'ada@example.com');
  await renderRouter('./src/app', { initialUrl: '/email-link?oobCode=oob-code-1' });
  await fireEvent.changeText(await screen.findByLabelText('Email address'), 'ada@exmaple.com');
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(/doesn't match/i);
  await fireEvent.changeText(screen.getByLabelText('Email address'), 'ada@example.com');
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));

  expect(await home()).toBeVisible();
});

test('an email link whose sign-in fails at the content API signs in on retry', async () => {
  network.pendingEmailLinks.set('oob-code-1', 'ada@example.com');
  network.contentApiDown = true;
  await renderRouter('./src/app', { initialUrl: '/email-link?oobCode=oob-code-1' });
  await fireEvent.changeText(await screen.findByLabelText('Email address'), 'ada@example.com');
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
  await screen.findByRole('alert');

  network.contentApiDown = false;
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));

  expect(await home()).toBeVisible();
});

test('an email link retried after its ID token expired refreshes the token first', async () => {
  network.pendingEmailLinks.set('oob-code-1', 'ada@example.com');
  network.contentApiDown = true;
  await renderRouter('./src/app', { initialUrl: '/email-link?oobCode=oob-code-1' });
  await fireEvent.changeText(await screen.findByLabelText('Email address'), 'ada@example.com');
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
  await screen.findByRole('alert');

  jest.setSystemTime(Date.now() + 61 * 60 * 1000);
  network.contentApiDown = false;
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));

  expect(await home()).toBeVisible();
  expect(secureStoreHolds('firebase-refresh-2')).toBe(true);
});

test('an expired email link says so and offers the way back', async () => {
  await renderRouter('./src/app', { initialUrl: '/email-link?oobCode=used-code' });
  await fireEvent.changeText(await screen.findByLabelText('Email address'), 'ada@example.com');
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(/link has expired or was already used/i);
  await fireEvent.press(screen.getByRole('button', { name: 'Back to sign in' }));
  expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeVisible();
});
