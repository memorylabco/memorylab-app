import { render } from '@testing-library/react';
import { StrictMode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';

import { AuthProvider } from '../../auth/AuthProvider';
import { ToastProvider } from '../../components/Toast';
import { revisionApp } from '../../revision/test/revisionApp';
import { routes } from '../../routes';
import { StorageProvider } from '../../storage/StorageProvider';
import { addressOf } from '../../test/address';
import { fakeSystemColorScheme } from '../../test/colorScheme';
import { testAuthServices } from '../../test/renderApp';
import { ThemeProvider } from '../../theme/ThemeProvider';

/** A signed-in user's whole app on a real database, seeded as `revisionApp` seeds it, opened with the theme too. */
export function settingsApp() {
  const app = revisionApp();
  return {
    ...app,
    open(path: string) {
      fakeSystemColorScheme('light');
      const router = createMemoryRouter(routes, { initialEntries: [path] });
      const view = render(
        <StrictMode>
          <StorageProvider storage={app.storage}>
            <ThemeProvider>
              <ToastProvider>
                <AuthProvider services={testAuthServices(app.firebase)}>
                  <RouterProvider router={router} />
                </AuthProvider>
              </ToastProvider>
            </ThemeProvider>
          </StorageProvider>
        </StrictMode>,
      );
      return { ...view, router, path: () => addressOf(router.state.location) };
    },
  };
}
