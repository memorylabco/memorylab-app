import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { Switch } from './Switch';

function ForgotButton() {
  const [on, setOn] = useState(false);
  return (
    <Switch
      label="Forgot button"
      description="Adds a third button for notes you couldn’t recall."
      checked={on}
      onCheckedChange={setOn}
    />
  );
}

describe('Switch', () => {
  it('is named by its label and described by its description', () => {
    render(<ForgotButton />);

    const toggle = screen.getByRole('switch', { name: 'Forgot button' });
    expect(toggle).toHaveAccessibleDescription('Adds a third button for notes you couldn’t recall.');
    expect(toggle).toHaveAttribute('aria-checked', 'false');
  });

  it('turns on and off when clicked, on its label too', async () => {
    const user = userEvent.setup();
    render(<ForgotButton />);
    const toggle = screen.getByRole('switch', { name: 'Forgot button' });

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'true');

    await user.click(screen.getByText('Forgot button'));
    expect(toggle).toHaveAttribute('aria-checked', 'false');
  });

  it('turns on with Space', async () => {
    const user = userEvent.setup();
    render(<ForgotButton />);

    await user.tab();
    await user.keyboard('[Space]');

    expect(screen.getByRole('switch', { name: 'Forgot button' })).toHaveAttribute('aria-checked', 'true');
  });
});
