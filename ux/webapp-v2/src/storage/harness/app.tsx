import '../../theme/theme.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';

import { AuthProvider } from '../../auth/AuthProvider';
import type { AuthServices, FirebaseAuth, SignedInUser } from '../../auth/services';
import { ToastProvider } from '../../components/Toast';
import { RestoreDrafts } from '../../notes/drafts';
import { routes } from '../../routes';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { startStorage, type Storage } from '../storage';
import { StorageProvider } from '../StorageProvider';

// The browser tests drive the app's screens on real storage here, signed in as `user` without Firebase.
const params = new URLSearchParams(location.search);
const storage = startStorage({ name: params.get('db') ?? 'harness' });
const user: SignedInUser = { id: params.get('user') ?? 'alice', email: 'ada@example.com', idToken: async () => '' };

const refused = () => Promise.reject(new Error('The app harness signs in no one else'));
const firebase: FirebaseAuth = {
  onUserChanged(listener) {
    listener(user);
    return () => {};
  },
  signInWithCustomToken: refused,
  isEmailLink: () => false,
  signInWithEmailLink: refused,
  signOut: async () => {},
};
const services: AuthServices = {
  firebase,
  extensionFirebase: () => firebase,
  leavePage: () => {},
  closeTab: () => {},
  sendToExtension: () => {},
};

const router = createMemoryRouter(routes, { initialEntries: [params.get('path') ?? '/'] });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StorageProvider storage={storage}>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider services={services}>
            <RestoreDrafts />
            <RouterProvider router={router} />
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </StorageProvider>
  </StrictMode>,
);

export type AppHarness = { storage: Storage; path(): string };

const app: AppHarness = { storage, path: () => router.state.location.pathname };
Object.assign(window, { app });
