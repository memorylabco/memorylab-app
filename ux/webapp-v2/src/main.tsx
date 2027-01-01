import '@fontsource/open-sans/400.css';
import '@fontsource/open-sans/600.css';
import '@fontsource/open-sans/700.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/plus-jakarta-sans/800.css';
import './theme/theme.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { SignOutEverywhere } from './account/SignOutEverywhere';
import { AuthProvider } from './auth/AuthProvider';
import { contentApiUrl } from './auth/config';
import { browserAuthServices } from './auth/firebase';
import { ToastProvider } from './components/Toast';
import { RestoreDrafts } from './notes/drafts';
import { KeepForOffline } from './offline/KeepForOffline';
import { routes } from './routes';
import { startStorage } from './storage/storage';
import { StorageProvider } from './storage/StorageProvider';
import { SyncAccount } from './sync/SyncAccount';
import { ThemeProvider } from './theme/ThemeProvider';

// Created before the first render, so /auth hears the extension's bridge announce itself.
const authServices = browserAuthServices();
const router = createBrowserRouter(routes);
const storage = startStorage({ sync: { contentApiUrl } });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StorageProvider storage={storage}>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider services={authServices}>
            <SyncAccount />
            <SignOutEverywhere />
            <KeepForOffline />
            <RestoreDrafts />
            <RouterProvider router={router} />
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </StorageProvider>
  </StrictMode>,
);
