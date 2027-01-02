import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { closeApps, currentPath, openApp, reloadApp } from '../test/renderApp';
import { settingsApp } from './test/settingsApp';

let app: ReturnType<typeof settingsApp>;
let user: ReturnType<typeof userEvent.setup>;

beforeEach(() => {
  app = settingsApp();
  user = userEvent.setup();
});

afterEach(() => {
  closeApps();
  localStorage.clear();
});

const settings = () => screen.findByRole('dialog', { name: 'Settings' });
const tab = (name: string) => screen.getByRole('tab', { name });
const panel = (name: string) => screen.findByRole('tabpanel', { name });

/** The names of the controls in the panel, in the order they're shown. */
const controls = async (name: string) =>
  [...(await panel(name)).querySelectorAll('button, a, [role="combobox"], [role="switch"], [role="radio"]')].map(
    (control) =>
      control.getAttribute('aria-label') ??
      (control.hasAttribute('aria-labelledby')
        ? control
            .getAttribute('aria-labelledby')!
            .split(' ')
            .map((id) => document.getElementById(id)?.textContent)
            .join(' ')
        : control.textContent),
  );

describe('the tabs of Settings', () => {
  it('open on Profile, which holds who is signed in, the theme and the account', async () => {
    app.open('/settings');
    await settings();

    expect(screen.getAllByRole('tab').map((each) => each.textContent)).toEqual(['Profile', 'Revision', 'AI', 'Capture']);
    expect(tab('Profile')).toHaveAttribute('aria-selected', 'true');
    expect(await panel('Profile')).toHaveTextContent('ada@example.com');
    expect(await controls('Profile')).toEqual(['Sign out', 'System', 'Light', 'Dark', 'Delete account…']);
  });

  it('hold every revision setting under Revision, and the AI’s under AI', async () => {
    app.settings({ reminderEnabled: true });
    app.open('/settings');
    await settings();

    await user.click(tab('Revision'));
    await waitFor(async () =>
      expect(await controls('Revision')).toEqual([
        'Notes per session',
        'Target recall',
        'Longest gap',
        'Forgot button',
        'Email me when notes are due',
        'Send it at',
      ]),
    );
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();

    await user.click(tab('AI'));
    expect(await controls('AI')).toEqual(['Use AI', 'Autopilot', 'Copilot']);
    expect(screen.queryByRole('combobox', { name: 'Target recall' })).not.toBeInTheDocument();
  });

  it('hold the extension, and Claude and ChatGPT, under Capture', async () => {
    app.open('/settings');
    await settings();

    await user.click(tab('Capture'));

    expect(await controls('Capture')).toEqual([
      'Get the extension',
      'Set it up in Claude and ChatGPT, opens in a new tab',
      'Copy the connector’s address',
    ]);
  });

  it('are moved between with the arrow keys, and Tab then goes into the one chosen', async () => {
    app.open('/settings');
    const dialog = await settings();
    await waitFor(() => expect(dialog).toHaveFocus());
    await user.tab();
    expect(within(dialog).getByRole('button', { name: 'Close' })).toHaveFocus();
    await user.tab();
    expect(tab('Profile')).toHaveFocus();

    await user.keyboard('{ArrowRight}');

    expect(tab('Revision')).toHaveFocus();
    await waitFor(() => expect(tab('Revision')).toHaveAttribute('aria-selected', 'true'));
    const revision = await panel('Revision');
    const limit = within(revision).getByRole('combobox', { name: 'Notes per session' });
    await waitFor(() => expect(limit).toBeEnabled());
    await user.tab();
    expect(revision).toHaveFocus();
    await user.tab();
    expect(limit).toHaveFocus();
  });

  it.each([
    ['/settings?tab=revision', 'Revision'],
    ['/settings?tab=ai', 'AI'],
    ['/settings?tab=capture', 'Capture'],
    ['/settings?tab=profile', 'Profile'],
    ['/settings?tab=no-such-tab', 'Profile'],
  ])('open at %s on %s', async (path, name) => {
    app.open(path);

    expect(await panel(name)).toBeInTheDocument();
  });

  it('are each in the address, and Back closes Settings whichever is open', async () => {
    const view = app.open('/notes?filter=no-cards');
    const field = await screen.findByRole('searchbox', { name: 'Filter notes' });
    await user.type(field, 'krebs');
    await user.click(screen.getByRole('link', { name: 'Profile and settings' }));
    await settings();
    expect(view.path()).toBe('/settings');

    await user.click(tab('Revision'));
    expect(view.path()).toBe('/settings?tab=revision');
    await user.click(tab('AI'));
    expect(view.path()).toBe('/settings?tab=ai');
    await act(() => view.router.navigate(-1));

    expect(view.path()).toBe('/notes?filter=no-cards');
    expect(screen.queryByRole('dialog', { name: 'Settings' })).not.toBeInTheDocument();
    expect(field).toBeInTheDocument();
    expect(field).toHaveValue('krebs');
  });

  it('keep their place through a reload, over the same page', async () => {
    const first = openApp('/notes', app.firebase, app.storage);
    await user.click(await screen.findByRole('link', { name: 'Profile and settings' }));
    await settings();
    await user.click(tab('AI'));
    first.close();

    reloadApp(app.firebase, app.storage);

    await panel('AI');
    expect(currentPath()).toBe('/settings?tab=ai');
    await user.click(within(await settings()).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(currentPath()).toBe('/notes'));
  });

  it('close to Home from any tab on a visit to the address', async () => {
    const view = app.open('/settings');
    await settings();
    await user.click(tab('Revision'));

    await user.click(within(await settings()).getByRole('button', { name: 'Close' }));

    await waitFor(() => expect(view.path()).toBe('/'));
  });

  it.each(['revision', 'ai'])('say on %s when the settings can’t be read', async (name) => {
    app.refuseReads('The disk is full');
    app.open(`/settings?tab=${name}`);

    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t read your settings.');
  });
});
