import { render, screen } from '@testing-library/react';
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
