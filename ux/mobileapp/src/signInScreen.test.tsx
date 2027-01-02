import { Dimensions, Linking, Platform, StyleSheet } from 'react-native';

import { markReminderOffered } from './reminders/reminderOffered';
import { hideKeyboard, navigationBar, network, setPhoneAppearance, showKeyboard, statusBar } from './test/fakes';
import { act, fireEvent, renderRouter, screen, waitFor } from './test/router';
import { onboardedServer } from './test/signedIn';

const window = { width: 390, height: 844, scale: 3, fontScale: 1 };
const homeIndicator = 34;
const keyboardHeight = 336;

beforeEach(async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  await markReminderOffered();
  network.server = onboardedServer();
  setPhoneAppearance('light');
  const { get } = Dimensions;
  jest.spyOn(Dimensions, 'get').mockImplementation((dim) => (dim === 'window' ? window : get(dim)));
});

afterEach(() => {
  jest.restoreAllMocks();
});

type Element = ReturnType<typeof screen.getByText>;
const ancestors = (element: Element): Element[] => (element.parent ? [element.parent, ...ancestors(element.parent)] : []);

// Jest lays nothing out, so the screen is given the boxes a phone would, the inner one ending above the home indicator.
async function layOut(element: Element) {
  const [inner, outer] = ancestors(element).filter(({ type, props }) => (type === 'View' && props.onLayout) || type === 'RNCSafeAreaView');
  const box = (y: number, height: number) => ({ nativeEvent: { layout: { x: 0, y, width: window.width, height } } });
  await fireEvent(outer, 'layout', box(0, window.height));
  await fireEvent(inner, 'layout', box(47, window.height - 47 - homeIndicator));
}

const raisedBy = (element: Element) =>
  Math.max(...ancestors(element).map((parent) => Number(StyleSheet.flatten(parent.props.style)?.paddingBottom ?? 0)));

const opacity = (element: Element) => StyleSheet.flatten(element.props.style).opacity ?? 1;

const opened = [
  ['the email screen', '/email-sign-in', 'Send sign-in link'],
  ['the email link screen', '/email-link?oobCode=oob-code-1', 'Sign in'],
] as const;

// On iOS each screen gives its own style and React Native's status bar has no say; on Android it is the other way round.
const statusText = (element: Element) =>
  Platform.OS === 'ios' ? ancestors(element).find(({ props }) => 'statusBarStyle' in props)?.props.statusBarStyle : statusBar.style;

describe.each([
  ['ios', 'light', undefined],
  ['android', 'light-content', 'dark-content'],
] as const)('in light mode, on %s', (os, light, following) => {
  beforeEach(() => jest.replaceProperty(Platform, 'OS', os));

  test.each([
    ['the sign-in screen', '/sign-in', 'Continue with email'],
    ...opened,
  ] as const)('the status bar is light on %s', async (_, url, name) => {
    await renderRouter('./src/app', { initialUrl: url });

    const button = await screen.findByRole('button', { name });

    await waitFor(() => expect(statusText(button)).toBe(light));
  });

  test('after signing in, the status bar follows the theme', async () => {
    await renderRouter('./src/app');
    await fireEvent.press(await screen.findByRole('button', { name: 'Continue with Google' }));

    const home = await screen.findByRole('header', { name: 'Memory Lab' });

    await waitFor(() => expect(statusText(home)).toBe(following));
  });
});

describe('in light mode, the buttons in Android’s navigation bar', () => {
  beforeEach(() => jest.replaceProperty(Platform, 'OS', 'android'));

  test.each([
    ['the sign-in screen', '/sign-in', 'Continue with email'],
    ...opened,
  ] as const)('are light on %s', async (_, url, name) => {
    await renderRouter('./src/app', { initialUrl: url });

    await screen.findByRole('button', { name });

    await waitFor(() => expect(navigationBar.buttons).toBe('light'));
  });

  test('follow the theme after signing in', async () => {
    await renderRouter('./src/app');
    await fireEvent.press(await screen.findByRole('button', { name: 'Continue with Google' }));

    await screen.findByRole('header', { name: 'Memory Lab' });

    await waitFor(() => expect(navigationBar.buttons).toBe('dark'));
  });
});

test.each([
  ['Terms', 'https://www.memorylab.co/terms-of-use'],
  ['Privacy Policy', 'https://www.memorylab.co/privacy-policy'],
])('%s opens on the website, where it can be read without signing in', async (name, document) => {
  const visited: string[] = [];
  jest.spyOn(Linking, 'openURL').mockImplementation(async (url) => void visited.push(url));
  await renderRouter('./src/app', { initialUrl: '/sign-in' });

  await fireEvent.press(await screen.findByRole('link', { name }));

  expect(visited).toEqual([document]);
});

describe.each(opened)('on %s', (_, url, name) => {
  const open = async () => {
    await renderRouter('./src/app', { initialUrl: url });
    return screen.findByRole('button', { name });
  };

  test('the keyboard leaves the button above it, and puts it back as it closes', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const button = await open();
    await layOut(button);
    const resting = raisedBy(button);

    await act(async () => showKeyboard('field'));
    expect(raisedBy(button)).toBeGreaterThanOrEqual(keyboardHeight - homeIndicator);

    await act(async () => hideKeyboard());
    expect(raisedBy(button)).toBe(resting);
  });

  test('the button looks disabled until an address is typed', async () => {
    const button = await open();
    expect(opacity(button)).toBeLessThan(1);

    await fireEvent.changeText(screen.getByLabelText('Email address'), 'ada@example.com');

    expect(opacity(button)).toBe(1);
  });
});
