import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Button } from './Button';
import { Popover } from './Popover';

function NewPage() {
  return (
    <>
      <Popover trigger={<Button>Sub-page</Button>} title="New sub-page">
        <label>
          Title <input />
        </label>
      </Popover>
      <button>Elsewhere</button>
    </>
  );
}

describe('Popover', () => {
  it('opens beside its button, which says it is expanded', async () => {
    const user = userEvent.setup();
    render(<NewPage />);
    const trigger = screen.getByRole('button', { name: 'Sub-page' });

    await user.click(trigger);

    expect(await screen.findByRole('dialog', { name: 'New sub-page' })).toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
  });

  it('closes with Escape and gives focus back to its button', async () => {
    const user = userEvent.setup();
    render(<NewPage />);
    const trigger = screen.getByRole('button', { name: 'Sub-page' });

    await user.click(trigger);
    await user.click(await screen.findByRole('textbox', { name: 'Title' }));
    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });

  it('closes when the user clicks outside it', async () => {
    const user = userEvent.setup();
    render(<NewPage />);

    await user.click(screen.getByRole('button', { name: 'Sub-page' }));
    await screen.findByRole('dialog');
    await user.click(screen.getByRole('button', { name: 'Elsewhere' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
