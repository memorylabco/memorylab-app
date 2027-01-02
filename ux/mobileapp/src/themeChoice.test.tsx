import { act, fireEvent, renderRouter, screen, waitFor, within } from './test/router';
import { AppState, Platform, type AppStateStatus } from 'react-native';

import { editorPage } from './test/editorPage';
import {
  nativeAppearance,
  navigationBar,
  relaunchAppearance,
  secureStoreReads,
  secureStoreWrites,
  setPhoneAppearance,
  statusBar,
} from './test/fakes';
import { signedIn } from './test/signedIn';

beforeEach(signedIn);
afterEach(() => jest.restoreAllMocks());

const ink = { light: '#1C1A17', dark: '#F3EFEA' };
const statusText = { light: 'dark-content', dark: 'light-content' };

const themeRow = () => screen.getByRole('button', { name: /^Theme/ });

async function openProfile() {
  await renderRouter('./src/app', { initialUrl: '/profile' });
  await screen.findByRole('header', { name: 'Profile' });
}

async function openThemes() {
  await fireEvent.press(themeRow());
  expect(await screen.findByRole('header', { name: 'Theme' })).toBeVisible();
}

async function chooseTheme(theme: 'System' | 'Light' | 'Dark') {
  await openThemes();
  await fireEvent.press(screen.getByRole('radio', { name: theme }));
  await waitFor(() => expect(screen.getByRole('radio', { name: theme })).toBeChecked());
  await fireEvent.press(screen.getByRole('button', { name: 'Back to profile' }));
  await screen.findByRole('header', { name: 'Profile' });
}

/** Closes the app and opens it again. */
async function restart(initialUrl = '/') {
  await screen.unmount();
  relaunchAppearance();
  await renderRouter('./src/app', { initialUrl });
}

async function expectDrawnIn(scheme: 'light' | 'dark', header = 'Profile') {
  await waitFor(() => expect(screen.getByRole('header', { name: header })).toHaveStyle({ color: ink[scheme] }));
  expect(nativeAppearance()).toBe(scheme);
  await waitFor(() => expect(statusBar.style).toBe(statusText[scheme]));
}

test('Profile shows Theme under App as System until the user picks another, from System, Light and Dark', async () => {
  await openProfile();

  expect(within(themeRow()).getByText('System')).toBeVisible();
  await openThemes();
  expect(screen.getAllByRole('radio').map((radio) => radio.props.accessibilityLabel)).toEqual(['System', 'Light', 'Dark']);
  expect(screen.getByRole('radio', { name: 'System' })).toBeChecked();
});

test.each([
  { phone: 'light', theme: 'Dark', scheme: 'dark' },
  { phone: 'dark', theme: 'Light', scheme: 'light' },
] as const)(
  'choosing $theme on a phone set to $phone draws the app, the status bar and the phone’s own views $scheme, whatever the phone then does',
  async ({ phone, theme, scheme }) => {
    setPhoneAppearance(phone);
    await openProfile();

    await chooseTheme(theme);

    expect(within(themeRow()).getByText(theme)).toBeVisible();
    await expectDrawnIn(scheme);
    await fireEvent.press(screen.getByRole('tab', { name: 'Home' }));
    await expectDrawnIn(scheme, 'Memory Lab');
    await act(() => setPhoneAppearance(phone === 'light' ? 'dark' : 'light'));
    await expectDrawnIn(scheme, 'Memory Lab');
  },
);

test('with System chosen the app follows the phone, and changes when the phone does', async () => {
  await openProfile();
  await chooseTheme('Dark');

  await chooseTheme('System');

  await expectDrawnIn('light');
  await act(() => setPhoneAppearance('dark'));
  await expectDrawnIn('dark');
  await act(() => setPhoneAppearance('light'));
  await expectDrawnIn('light');
});

describe('the buttons in Android’s navigation bar', () => {
  beforeEach(() => jest.replaceProperty(Platform, 'OS', 'android'));

  test.each([
    { phone: 'light', theme: 'Dark', buttons: 'light' },
    { phone: 'dark', theme: 'Light', buttons: 'dark' },
  ] as const)('turn $buttons when $theme is chosen on a phone set to $phone', async ({ phone, theme, buttons }) => {
    setPhoneAppearance(phone);
    await openProfile();

    await chooseTheme(theme);

    await waitFor(() => expect(navigationBar.buttons).toBe(buttons));
  });

  test('change with the phone while the app is open, with System chosen', async () => {
    setPhoneAppearance('light');
    await openProfile();
    await waitFor(() => expect(navigationBar.buttons).toBe('dark'));

    await act(() => setPhoneAppearance('dark'));
    await waitFor(() => expect(navigationBar.buttons).toBe('light'));

    await act(() => setPhoneAppearance('light'));
    await waitFor(() => expect(navigationBar.buttons).toBe('dark'));
  });
});

test('the theme chosen is kept across a restart, and the first screen the app draws is in it', async () => {
  await openProfile();
  await chooseTheme('Dark');
  let release!: () => void;
  secureStoreReads.heldKey = { key: 'theme', until: new Promise((resolve) => (release = resolve)) };

  await restart();

  expect(screen.queryByRole('header', { name: 'Memory Lab' })).toBeNull();
  await act(async () => release());
  await expectDrawnIn('dark', 'Memory Lab');
  await fireEvent.press(screen.getByRole('tab', { name: 'Profile' }));
  expect(within(await screen.findByRole('button', { name: /^Theme/ })).getByText('Dark')).toBeVisible();
});

test('a theme chosen while the picker is still reading the old one is kept when that read ends', async () => {
  await openProfile();
  let release!: () => void;
  secureStoreReads.heldKey = { key: 'theme', until: new Promise((resolve) => (release = resolve)) };
  await openThemes();

  await fireEvent.press(screen.getByRole('radio', { name: 'Dark' }));
  await waitFor(() => expect(screen.getByRole('radio', { name: 'Dark' })).toBeChecked());
  await act(async () => release());

  expect(screen.getByRole('radio', { name: 'Dark' })).toBeChecked();
  await expectDrawnIn('dark', 'Theme');
});

test('the note editor opens in the theme chosen', async () => {
  await openProfile();
  await chooseTheme('Dark');

  await fireEvent.press(screen.getByRole('button', { name: 'New note' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Write it myself' }));

  const { document } = await editorPage();
  expect(document.defaultView!.getComputedStyle(document.body).backgroundColor).toBe('rgb(18, 17, 16)');
  expect(screen.getByTestId('webview')).toHaveStyle({ backgroundColor: '#121110' });
});

test('signing out keeps the theme on the phone for the next sign-in', async () => {
  await openProfile();
  await chooseTheme('Dark');

  await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));
  expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeVisible();
  await signedIn();
  await restart();

  await expectDrawnIn('dark', 'Memory Lab');
});

test('a theme the phone cannot read follows the phone, says so on Profile, and applies once the app is back in front and can read it', async () => {
  const onChange = new Set<(state: AppStateStatus) => void>();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    onChange.add(listener);
    return { remove: () => onChange.delete(listener) };
  });
  await openProfile();
  await chooseTheme('Dark');
  secureStoreReads.failKey = 'theme';

  await restart('/profile');

  expect(within(await screen.findByRole('button', { name: /^Theme/ })).getByText('Couldn’t read')).toBeVisible();
  await expectDrawnIn('light');
  secureStoreReads.failKey = undefined;
  await act(async () => onChange.forEach((listener) => listener('active')));
  await expectDrawnIn('dark');
  expect(within(themeRow()).getByText('Dark')).toBeVisible();
});

test('a theme the phone cannot keep says so, and the app stays in the theme it had', async () => {
  await openProfile();
  await openThemes();
  secureStoreWrites.failSets = true;

  await fireEvent.press(screen.getByRole('radio', { name: 'Dark' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('Memory Lab couldn’t keep this choice on the phone. Try again.');
  expect(screen.getByRole('radio', { name: 'System' })).toBeChecked();
  await expectDrawnIn('light', 'Theme');
});

test('a theme the phone cannot keep, chosen while the picker is still reading, leaves the theme it had ticked once the read ends', async () => {
  await openProfile();
  await chooseTheme('Dark');
  let release!: () => void;
  secureStoreReads.heldKey = { key: 'theme', until: new Promise((resolve) => (release = resolve)) };
  await openThemes();
  secureStoreWrites.failSets = true;

  await fireEvent.press(screen.getByRole('radio', { name: 'Light' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Memory Lab couldn’t keep this choice on the phone. Try again.');
  await act(async () => release());

  await waitFor(() => expect(screen.getByRole('radio', { name: 'Dark' })).toBeChecked());
  await expectDrawnIn('dark', 'Theme');
});
