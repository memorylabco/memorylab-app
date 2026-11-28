import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Button } from './Button';

describe('Button', () => {
  it('runs its action when pressed with the mouse or the keyboard', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Create deck</Button>);

    await user.click(screen.getByRole('button', { name: 'Create deck' }));
    await user.keyboard('{Enter}');

    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it('ignores presses while disabled', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <Button onClick={onClick} disabled>
        Create deck
      </Button>,
    );

    await user.click(screen.getByRole('button', { name: 'Create deck' }));

    expect(onClick).not.toHaveBeenCalled();
  });

  it('takes its class from a function of its state', () => {
    render(
      <Button disabled className={(state) => (state.disabled ? 'unavailable' : 'ready')}>
        Create deck
      </Button>,
    );

    expect(screen.getByRole('button', { name: 'Create deck' })).toHaveClass('unavailable');
  });
});
