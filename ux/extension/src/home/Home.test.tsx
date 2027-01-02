import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { installChrome } from '../test/fakeChrome';
import { Home } from './Home';

it("opens the web app's revision in a new tab from Revise", async () => {
  vi.stubEnv('VITE_WEB_APP_URL', 'https://app.example');
  installChrome().stored.set('session', { id: 's', userId: 'u1', email: 'ada@example.com', token: 't', refreshToken: 'r', expiresAt: Date.now() + 3_600_000 });
  render(<Home />);

  const revise = await screen.findByRole('link', { name: 'Revise' });

  expect(revise).toHaveAttribute('href', 'https://app.example/revision');
  expect(revise).toHaveAttribute('target', '_blank');
});

it.each([
  ['signed out', false],
  ['signed in', true],
])('opens the tour again from How it works, %s', async (_, signedIn) => {
  const browser = installChrome();
  if (signedIn) {
    browser.stored.set('session', { userId: 'u1', email: 'ada@example.com', token: 't', refreshToken: 'r', expiresAt: Date.now() + 3_600_000 });
  }
  render(<Home />);

  fireEvent.click(await screen.findByRole('button', { name: 'How it works' }));

  await waitFor(() => expect(browser.openedTabs).toEqual(['chrome-extension://memorylab/welcome.html']));
});
