import { render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { AuthProvider } from '../auth/AuthProvider';
import { extensionMessenger } from '../auth/extensionMessenger';
import type { AuthServices } from '../auth/services';
import { ToastProvider } from '../components/Toast';
import { routes } from '../routes';
import type { Storage } from '../storage/storage';
import { StorageProvider } from '../storage/StorageProvider';
import { ThemeProvider } from '../theme/ThemeProvider';
import { fakeSystemColorScheme } from './colorScheme';
import { FakeFirebase } from './fakeFirebase';
import { testStorage } from './testStorage';

// The signed-in app shows its sidebar on every screen.
const appLandmark = 'nav[aria-label="Main"]';
export const findApp = () => screen.findByRole('navigation', { name: 'Main' });
export const queryApp = () => screen.queryByRole('navigation', { name: 'Main' });

export function testAuthServices(
  firebase: FakeFirebase,
  browser = { left: [] as string[], closed: false },
  signal?: AbortSignal,
): AuthServices {
  return {
    firebase,
    extensionFirebase: () => firebase.separate(),
    leavePage: (target) => browser.left.push(target),
    replacePage: (target) => browser.left.push(target),
    closeTab: () => {
      browser.closed = true;
    },
    sendToExtension: extensionMessenger(window, signal),
  };
}

// Services for a test that needs a user already signed in, with the session restored before the first render.
export const signedInServices = () =>
  testAuthServices(new FakeFirebase({ signedInAs: 'ada@example.com', restoredBeforeSubscribing: true }));

const open = new Set<() => void>();

export function closeApps() {
  for (const close of open) close();
  open.clear();
  window.history.replaceState(null, '', '/');
}

// Opens the app at a URL, as a new page load. The browser's navigations away and tab closes are recorded.
export function openApp(url: string, firebase: FakeFirebase, storage: Storage = testStorage().storage) {
  window.history.replaceState(null, '', url);
  return reloadApp(firebase, storage);
}

// Opens the app where the browser is, as a reload does, with what the browser keeps of the history entry.
export function reloadApp(firebase: FakeFirebase, storage: Storage) {
  fakeSystemColorScheme('light');
  const page = new AbortController();
  const browser = { left: [] as string[], closed: false };
  // Records whether the signed-in app ever painted, so a test can tell it never flashed.
  const painted = { app: false };
  const observer = new MutationObserver(() => {
    if (document.querySelector(appLandmark)) painted.app = true;
  });
  observer.observe(document.body, { childList: true, subtree: true });

  const router = createBrowserRouter(routes);
  const view = render(
    <StrictMode>
      <StorageProvider storage={storage}>
        <ThemeProvider>
          <ToastProvider>
            <AuthProvider services={testAuthServices(firebase, browser, page.signal)}>
              <RouterProvider router={router} />
            </AuthProvider>
          </ToastProvider>
        </ThemeProvider>
      </StorageProvider>
    </StrictMode>,
  );
  const close = () => {
    observer.disconnect();
    page.abort();
    view.unmount();
    router.dispose();
    open.delete(close);
  };
  open.add(close);
  return { ...view, browser, painted, close };
}

export const currentPath = () => window.location.pathname + window.location.search;
