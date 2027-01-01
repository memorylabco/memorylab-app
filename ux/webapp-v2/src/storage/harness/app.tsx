// The app's own fonts, so what the tests measure is what the app draws.
import '@fontsource/open-sans/400.css';
import '@fontsource/open-sans/600.css';
import '@fontsource/open-sans/700.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/plus-jakarta-sans/800.css';
import '../../theme/theme.css';
import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';

import { SignOutEverywhere } from '../../account/SignOutEverywhere';
import { useAccount } from '../../account/useAccount';
import { AuthProvider } from '../../auth/AuthProvider';
import type { AuthServices, FirebaseAuth, SignedInUser } from '../../auth/services';
import { ToastProvider } from '../../components/Toast';
import { RestoreDrafts } from '../../notes/drafts';
import { routes } from '../../routes';
import { SyncAccount } from '../../sync/SyncAccount';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { startStorage, type Storage } from '../storage';
import { StorageProvider } from '../StorageProvider';

// The browser tests drive the app's screens on real storage here, signed in as `user` without Firebase. Given `api`,
// it syncs with the test's content API, using `token` as every ID token.
const params = new URLSearchParams(location.search);
const contentApiUrl = params.get('api');
const storage = startStorage({
  name: params.get('db') ?? 'harness',
  ...(contentApiUrl
    ? {
        sync: {
          contentApiUrl,
          everyMs: Number(params.get('syncEveryMs')) || undefined,
          lastRequestWaitMs: Number(params.get('lastRequestWaitMs')) || undefined,
          requestWaitMs: Number(params.get('requestWaitMs')) || undefined,
          failingAfterMs: Number(params.get('failingAfterMs')) || undefined,
        },
      }
    : {}),
});
// The tests' accounts read as having completed onboarding, unless the page is opened with `onboarding`.
const appStorage: Storage = params.has('onboarding')
  ? storage
  : {
      ...storage,
      read: (name, ...args) => (name === 'onboardingCompleted' ? Promise.resolve(true as never) : storage.read(name, ...args)),
    };
const token = params.get('token') ?? '';
const user: SignedInUser = { id: params.get('user') ?? 'alice', email: 'ada@example.com', idToken: async () => token };

let current: SignedInUser | null = user;
const listeners = new Set<(user: SignedInUser | null) => void>();
const refused = () => Promise.reject(new Error('The app harness signs in no one else'));
const firebase: FirebaseAuth = {
  onUserChanged(listener) {
    listeners.add(listener);
    listener(current);
    return () => {
      listeners.delete(listener);
    };
  },
  signInWithCustomToken: refused,
  isEmailLink: () => false,
  signInWithEmailLink: refused,
  async signOut() {
    current = null;
    for (const listener of listeners) listener(null);
  },
};
const services: AuthServices = {
  firebase,
  extensionFirebase: () => firebase,
  leavePage: () => {},
  replacePage: () => {},
  closeTab: () => {},
  sendToExtension: () => {},
};

const router = createMemoryRouter(routes, { initialEntries: [params.get('path') ?? '/'] });

type Account = ReturnType<typeof useAccount>;
export type AccountAction = 'signOut' | 'sendThenSignOut' | 'deleteAccount';
type Acted = { settled: boolean; ok?: boolean; error?: string };

let account: Account | undefined;
const acted: Record<string, Acted> = {};
const cancels: Record<string, AbortController> = {};

function ExposeAccount() {
  const latest = useAccount(contentApiUrl ?? undefined);
  useEffect(() => {
    account = latest;
  });
  return null;
}

// Without a content API nothing syncs, so the first sync is recorded as finished before any screen opens.
const opening = contentApiUrl
  ? Promise.resolve()
  : storage.write('finishFirstSync' as never, ...([user.id] as never[])).then(
      () => undefined,
      () => undefined,
    );

const render = () =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <StorageProvider storage={appStorage}>
        <ThemeProvider>
          <ToastProvider>
            <AuthProvider services={services}>
              {contentApiUrl && <SyncAccount />}
              <SignOutEverywhere />
              <ExposeAccount />
              <RestoreDrafts />
              <RouterProvider router={router} />
            </AuthProvider>
          </ToastProvider>
        </ThemeProvider>
      </StorageProvider>
    </StrictMode>,
  );

export type AppHarness = {
  storage: Storage;
  path(): string;
  back(): void;
  /** Starts one of the account's actions and returns at once. */
  act(key: string, action: AccountAction): void;
  /** Gives up waiting for an action, as the sign-out warning's Cancel does. */
  cancel(key: string): void;
  acted(key: string): Acted | undefined;
  unsent(): number | undefined;
};

const app: AppHarness = {
  storage,
  path: () => (router.state.location.mask ?? router.state.location).pathname,
  back: () => void router.navigate(-1),
  act(key, action) {
    acted[key] = { settled: false };
    const controller = (cancels[key] = new AbortController());
    Promise.resolve()
      .then(async () => void (await (action === 'sendThenSignOut' ? account!.sendThenSignOut(controller.signal) : account![action]())))
      .then(
        () => (acted[key] = { settled: true, ok: true }),
        (err: Error) => (acted[key] = { settled: true, ok: false, error: err.message }),
      );
  },
  cancel: (key) => cancels[key]?.abort(),
  acted: (key) => acted[key],
  unsent: () => account?.unsent,
};
Object.assign(window, { app });
void opening.then(render);
