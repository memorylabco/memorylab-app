import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeSystemColorScheme } from '../test/colorScheme';
import { ThemeProvider } from './ThemeProvider';
import { ThemeToggle } from './ThemeToggle';

function renderApp() {
  return render(
    <ThemeProvider>
      <ThemeToggle />
    </ThemeProvider>,
  );
}

const shownTheme = () => document.documentElement.dataset.theme;

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

describe('choosing the theme', () => {
  it('follows the system by default, also when the system changes while the app is open', () => {
    const system = fakeSystemColorScheme('light');
    renderApp();

    expect(screen.getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'true');
    expect(shownTheme()).toBe('light');

    act(() => system.set('dark'));
    expect(shownTheme()).toBe('dark');

    act(() => system.set('light'));
    expect(shownTheme()).toBe('light');
  });

  it('keeps Light or Dark whatever the system changes to', async () => {
    const user = userEvent.setup();
    const system = fakeSystemColorScheme('dark');
    renderApp();

    await user.click(screen.getByRole('button', { name: 'Light' }));
    expect(shownTheme()).toBe('light');
    act(() => system.set('light'));
    act(() => system.set('dark'));
    expect(shownTheme()).toBe('light');

    await user.click(screen.getByRole('button', { name: 'Dark' }));
    act(() => system.set('light'));
    expect(shownTheme()).toBe('dark');
  });

  it('follows the system again after going back to System', async () => {
    const user = userEvent.setup();
    const system = fakeSystemColorScheme('light');
    renderApp();

    await user.click(screen.getByRole('button', { name: 'Dark' }));
    await user.click(screen.getByRole('button', { name: 'System' }));
    expect(shownTheme()).toBe('light');

    act(() => system.set('dark'));
    expect(shownTheme()).toBe('dark');
  });

  it('remembers the choice the next time the app opens', async () => {
    const user = userEvent.setup();
    fakeSystemColorScheme('light');
    const first = renderApp();
    await user.click(screen.getByRole('button', { name: 'Dark' }));
    first.unmount();
    delete document.documentElement.dataset.theme;

    renderApp();

    expect(shownTheme()).toBe('dark');
    expect(screen.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('takes up a choice made in another tab', () => {
    fakeSystemColorScheme('light');
    renderApp();

    act(() => {
      localStorage.setItem('memorylab-theme', 'dark');
      window.dispatchEvent(new StorageEvent('storage', { key: 'memorylab-theme', newValue: 'dark' }));
    });

    expect(shownTheme()).toBe('dark');
    expect(screen.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');
  });
});
