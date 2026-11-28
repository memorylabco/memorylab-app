import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { ToggleGroup } from './ToggleGroup';

const options = [
  { value: '10', label: '10' },
  { value: '20', label: '20' },
  { value: 'all', label: 'All due' },
];

function NotesPerSession() {
  const [value, setValue] = useState('10');
  return (
    <>
      <ToggleGroup aria-label="Notes per session" options={options} value={value} onValueChange={setValue} />
      <output>{value}</output>
    </>
  );
}

describe('ToggleGroup', () => {
  it('keeps exactly one option pressed as the user chooses', async () => {
    const user = userEvent.setup();
    render(<NotesPerSession />);
    const group = screen.getByRole('group', { name: 'Notes per session' });
    expect(group).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'All due' }));

    expect(screen.getByRole('button', { name: 'All due' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '10' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('status')).toHaveTextContent('all');
  });

  it('keeps the chosen option when it is pressed again', async () => {
    const user = userEvent.setup();
    render(<NotesPerSession />);

    await user.click(screen.getByRole('button', { name: '10' }));

    expect(screen.getByRole('button', { name: '10' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('10');
  });

  it('moves between options with the arrow keys and chooses with Space', async () => {
    const user = userEvent.setup();
    render(<NotesPerSession />);

    await user.tab();
    await user.keyboard('{ArrowRight}{ArrowRight}[Space]');

    expect(screen.getByRole('status')).toHaveTextContent('all');
  });
});
