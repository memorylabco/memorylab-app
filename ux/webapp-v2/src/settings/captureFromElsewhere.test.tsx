import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { contentApiUrl } from '../auth/config';
import { closeApps } from '../test/renderApp';
import { settingsApp } from './test/settingsApp';

const address = `${contentApiUrl}/mcp`;

let user: ReturnType<typeof userEvent.setup>;

beforeEach(() => {
  user = userEvent.setup();
  settingsApp().open('/settings?tab=capture');
});

afterEach(() => {
  vi.restoreAllMocks();
  closeApps();
  localStorage.clear();
});

const section = () => screen.findByRole('region', { name: 'Capture from elsewhere' });
const copy = async () => user.click(within(await section()).getByRole('button', { name: 'Copy the connector’s address' }));

describe('capturing from elsewhere, in Settings', () => {
  it('offers the Chrome extension', async () => {
    const link = within(await section()).getByRole('link', { name: 'Get the extension' });

    expect(link).toHaveAttribute('href', expect.stringContaining('chromewebstore.google.com'));
  });

  it('says what Claude and ChatGPT can do, and opens how to set them up in a new tab', async () => {
    const link = within(await section()).getByRole('link', { name: 'Set it up in Claude and ChatGPT, opens in a new tab' });

    expect(link).toHaveAccessibleDescription(/“add this to Memory Lab”.*becomes a note.*find your notes/);
    expect(link).toHaveAttribute('href', 'https://www.memorylab.co/connectors');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('shows the connector’s address on the content API, and copies it', async () => {
    expect(await section()).toHaveTextContent(address);

    await copy();

    expect(await screen.findByText('Address copied')).toBeInTheDocument();
    expect(await navigator.clipboard.readText()).toBe(address);
  });

  it('says when the browser won’t copy the address', async () => {
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new DOMException('Denied', 'NotAllowedError'));

    await copy();

    expect(await screen.findByText('Couldn’t copy the address. Select it and copy it yourself.')).toBeInTheDocument();
  });
});
