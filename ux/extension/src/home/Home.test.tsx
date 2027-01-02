import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { Home } from './Home';

it("opens the web app's revision in a new tab from Revise", () => {
  vi.stubEnv('VITE_WEB_APP_URL', 'https://app.example');
  render(<Home />);

  const revise = screen.getByRole('link', { name: 'Revise' });

  expect(revise).toHaveAttribute('href', 'https://app.example/revision');
  expect(revise).toHaveAttribute('target', '_blank');
});
