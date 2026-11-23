import { act, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { signedIn } from './test/signedIn';

// jest-expo wraps each native module anew for every caller, so these are the fakes underneath.
beforeEach(signedIn);

const { NativeModulesProxy } = jest.requireActual<{
  NativeModulesProxy: Record<string, Record<string, jest.Mock>>;
}>('expo-modules-core');
const nativeFontLoader = jest.requireActual<{ loadAsync: jest.Mock }>(
  '../node_modules/expo-font/mocks/ExpoFontLoader',
);

test('the splash stays up until the fonts have loaded', async () => {
  const splash = NativeModulesProxy.ExpoSplashScreen;
  const pending: (() => void)[] = [];
  nativeFontLoader.loadAsync.mockImplementation(
    () => new Promise<void>((resolve) => pending.push(resolve)),
  );

  await renderRouter('./src/app');

  await waitFor(() => expect(pending.length).toBeGreaterThan(0));
  expect(splash.hide).not.toHaveBeenCalled();
  expect(screen.queryByRole('header', { name: 'Memory Lab' })).toBeNull();

  await act(async () => pending.forEach((resolve) => resolve()));

  expect(splash.hide).toHaveBeenCalled();
  expect(screen.getByRole('header', { name: 'Memory Lab' })).toBeVisible();
});
