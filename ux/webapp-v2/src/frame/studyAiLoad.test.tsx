import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { expect, it, vi } from 'vitest';

import { AuthProvider } from '../auth/AuthProvider';
import { ToastProvider } from '../components/Toast';
import { routes } from '../routes';
import { StorageProvider } from '../storage/StorageProvider';
import { signedInServices } from '../test/renderApp';
import { testStorage } from '../test/testStorage';
import { typedText } from '../update/typedText';

// As the browser fails to fetch the panel's code, offline before it was ever loaded.
vi.doMock('../studyAi/StudyAiPanel', () => {
  throw new TypeError('Failed to fetch dynamically imported module');
});

it('counts a question typed before its code failed to load as text a reload would lose, though the panel is closed', async () => {
  let fail!: () => void;
  const failed = new Promise<void>((resolve) => (fail = resolve));
  vi.doMock('../studyAi/StudyAiPanel', async () => {
    await failed;
    throw new TypeError('Failed to fetch dynamically imported module');
  });
  const user = userEvent.setup();
  render(
    <StorageProvider storage={testStorage().storage}>
      <AuthProvider services={signedInServices()}>
        <ToastProvider>
          <RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/'] })} />
        </ToastProvider>
      </AuthProvider>
    </StorageProvider>,
  );
  await user.click(await screen.findByRole('button', { name: 'Open Study AI' }));
  await user.keyboard('Why cristae?{Enter}');
  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Close Study AI' }));
  expect(typedText()).toBe('lost');
  await user.click(screen.getByRole('button', { name: 'Open Study AI' }));
  expect(screen.getByRole('textbox', { name: 'Ask Study AI' })).toHaveValue('Why cristae?');
  await user.keyboard('{Enter}');

  await act(async () => fail());

  expect(await screen.findByRole('alert')).toHaveTextContent('Study AI couldn’t load.');
  expect(typedText()).toBe('lost');
  expect(screen.getByRole('complementary', { name: 'Study AI' })).not.toHaveAttribute('aria-busy');
  await user.clear(screen.getByRole('textbox', { name: 'Ask Study AI' }));
  expect(typedText()).toBe('kept');
  await user.type(screen.getByRole('textbox', { name: 'Ask Study AI' }), 'Why cristae?');
  await user.click(within(screen.getByRole('complementary', { name: 'Study AI' })).getByRole('button', { name: 'Close Study AI' }));
  expect(typedText()).toBe('lost');
  await user.click(screen.getByRole('button', { name: 'Open Study AI' }));
  expect(typedText()).toBe('lost');

  await user.clear(screen.getByRole('textbox', { name: 'Ask Study AI' }));
  expect(typedText()).toBe('kept');
});

it("says Study AI couldn't load, and keeps the rest of the app, when its code can't be fetched", async () => {
  // Wide enough for the sidebar to stay beside the panel.
  vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1280);
  const user = userEvent.setup();
  render(
    <StorageProvider storage={testStorage().storage}>
      <AuthProvider services={signedInServices()}>
        <ToastProvider>
          <RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/'] })} />
        </ToastProvider>
      </AuthProvider>
    </StorageProvider>,
  );

  await user.click(await screen.findByRole('button', { name: 'Open Study AI' }));

  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('Study AI couldn’t load.');
  expect(screen.getByRole('complementary', { name: 'Study AI' })).toContainElement(alert);
  expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument();

  await user.click(within(screen.getByRole('complementary', { name: 'Study AI' })).getByRole('button', { name: 'Close Study AI' }));
  expect(screen.queryByRole('complementary', { name: 'Study AI' })).not.toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Open Study AI' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Study AI couldn’t load.');
  vi.doUnmock('../studyAi/StudyAiPanel');
  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Close Study AI' }));
  await user.click(screen.getByRole('button', { name: 'Open Study AI' }));

  expect(await screen.findByRole('button', { name: 'Start a new thread' }, { timeout: 15_000 })).toBeInTheDocument();
}, 30_000);
