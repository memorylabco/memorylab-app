import { render, screen, within } from '@testing-library/react';
import { act } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AuthProvider } from './auth/AuthProvider';
import { ToastProvider } from './components/Toast';
import { routes } from './routes';
import { StorageProvider } from './storage/StorageProvider';
import { signedInServices } from './test/renderApp';
import { testStorage } from './test/testStorage';

// Opens the signed-in app at the last of `entries`, with the others behind it in the tab's history.
async function openApp(...entries: string[]) {
  const router = createMemoryRouter(routes, { initialEntries: entries, initialIndex: entries.length - 1 });
  const view = render(
    <StorageProvider storage={testStorage().storage}>
      <ToastProvider>
        <AuthProvider services={signedInServices()}>
          <RouterProvider router={router} />
        </AuthProvider>
      </ToastProvider>
    </StorageProvider>,
  );
  await screen.findByRole('banner');
  return { router, ...view };
}

const here = () => within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByText(/./, { selector: '[aria-current="page"]' });

let unmount: (() => void) | undefined;

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  unmount?.();
  unmount = undefined;
});

describe("v1's addresses", () => {
  it.each([
    ['/', 'Home'],
    ['/notes', 'All notes'],
    ['/archive', 'Archive'],
    ['/revision', 'Revise'],
    ['/decks/d1', 'Deck'],
    ['/pages/p1', 'Page'],
    ['/connections', 'Connections'],
  ])('opens %s at the same path, on %s', async (path, name) => {
    const app = await openApp(path);
    unmount = app.unmount;

    expect(app.router.state.location.pathname).toBe(path);
    expect(here()).toHaveTextContent(name);
  });

  it('opens Home from /discover', async () => {
    const app = await openApp('/discover');
    unmount = app.unmount;

    expect(app.router.state.location.pathname).toBe('/');
    expect(here()).toHaveTextContent('Home');
  });

  it("opens the page from /pages/<id>/<view>, whatever v1's view was", async () => {
    const app = await openApp('/pages/p1/revision');
    unmount = app.unmount;

    expect(app.router.state.location.pathname).toBe('/pages/p1');
    expect(here()).toHaveTextContent('Page');
  });

  it.each([
    ['/discover', '/'],
    ['/pages/p1/revision', '/pages/p1'],
  ])('goes Back past %s to the screen before it', async (path, redirected) => {
    const app = await openApp('/archive', path);
    unmount = app.unmount;
    expect(app.router.state.location.pathname).toBe(redirected);

    await act(() => app.router.navigate(-1));

    expect(app.router.state.location.pathname).toBe('/archive');
  });
});
