import { markReminderOffered } from './reminders/reminderOffered';
import { digests, network, reviewer, secureStoreHolds } from './test/fakes';
import { fireEvent, renderRouter, screen, waitFor } from './test/router';
import { onboardedServer } from './test/signedIn';

beforeEach(async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  await markReminderOffered();
  network.server = onboardedServer();
});

afterEach(() => {
  jest.restoreAllMocks();
});

const home = () => screen.findByRole('header', { name: 'Memory Lab' });

async function typeAddress(address: string) {
  await renderRouter('./src/app', { initialUrl: '/email-sign-in' });
  await fireEvent.changeText(await screen.findByLabelText('Email address'), address);
}

async function signIn(password: string) {
  await fireEvent.changeText(await screen.findByLabelText('Password'), password);
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
}

test.each([reviewer.email, ' Reviewer@Example.com '])(
  "a store's reviewer signs in with a password, and is sent no link: %j",
  async (address) => {
    await typeAddress(address);
    await signIn(reviewer.password);

    expect(await home()).toBeVisible();
    expect(secureStoreHolds('firebase-refresh-1')).toBe(true);
    expect(network.pendingEmailLinks.size).toBe(0);
  },
);

test("the keyboard's send key, pressed before the app knows a reviewer's address, sends no link", async () => {
  let release!: () => void;
  digests.held = new Promise((resolve) => (release = resolve));
  await typeAddress(reviewer.email);

  // fireEvent waits for the handler, which waits for the digest.
  const submitted = fireEvent(screen.getByLabelText('Email address'), 'submitEditing');
  expect(screen.queryByLabelText('Password')).toBeNull();
  release();
  await submitted;

  expect(network.pendingEmailLinks.size).toBe(0);
  expect(await screen.findByLabelText('Password')).toBeVisible();
});

test('any other address is sent a link and never asked for a password', async () => {
  await typeAddress('ada@example.com');
  expect(screen.queryByLabelText('Password')).toBeNull();

  await fireEvent.press(screen.getByRole('button', { name: 'Send sign-in link' }));

  expect(await screen.findByText(/we sent a sign-in link to ada@example.com/i)).toBeVisible();
  expect(screen.queryByLabelText('Password')).toBeNull();
});

test("changing a reviewer's address to another takes the password field away", async () => {
  await typeAddress(reviewer.email);
  await signIn('wrong');
  await screen.findByRole('alert');

  await fireEvent.changeText(screen.getByLabelText('Email address'), `${reviewer.email}.au`);

  await waitFor(() => expect(screen.queryByLabelText('Password')).toBeNull());
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByRole('button', { name: 'Send sign-in link' })).toBeEnabled();
});

test.each([
  ['a wrong password', () => {}, 'wrong', "That password doesn't match this account. Check it and try again."],
  ['too many wrong ones', () => (network.passwordsLocked = true), reviewer.password, 'Too many tries. Wait a few minutes, then try again.'],
  ['no connection', () => (network.offline = true), reviewer.password, "We couldn't sign you in. Check your connection and try again."],
])('a reviewer is told what went wrong: %s', async (_, goWrong, password, message) => {
  goWrong();
  await typeAddress(reviewer.email);
  await signIn(password);

  expect(await screen.findByRole('alert')).toHaveTextContent(message);
  expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
});
