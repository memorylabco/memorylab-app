import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { Select } from './Select';

const recall = [
  { value: '0.8', label: '80%' },
  { value: '0.85', label: '85%' },
  { value: '0.9', label: '90%' },
  { value: '0.95', label: '95%' },
];

function TargetRecall() {
  const [value, setValue] = useState('0.9');
  return (
    <>
      <Select label="Target recall" items={recall} value={value} onValueChange={setValue} />
      <output>{value}</output>
    </>
  );
}

describe('Select', () => {
  it('shows the chosen option, labelled', () => {
    render(<TargetRecall />);

    expect(screen.getByRole('combobox', { name: 'Target recall' })).toHaveTextContent('90%');
  });

  it('lists the options and takes the one clicked', async () => {
    const user = userEvent.setup();
    render(<TargetRecall />);

    await user.click(screen.getByRole('combobox', { name: 'Target recall' }));
    expect(await screen.findByRole('option', { name: '90%' })).toHaveAttribute('aria-selected', 'true');
    await user.click(screen.getByRole('option', { name: '95%' }));

    await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
    expect(screen.getByRole('combobox', { name: 'Target recall' })).toHaveTextContent('95%');
    expect(screen.getByRole('status')).toHaveTextContent('0.95');
  });

  it('is chosen from with the keyboard', async () => {
    const user = userEvent.setup();
    render(<TargetRecall />);

    screen.getByRole('combobox', { name: 'Target recall' }).focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByRole('option', { name: '90%' })).toHaveFocus());
    await user.keyboard('{ArrowUp}{Enter}');

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('0.85'));
  });
});
