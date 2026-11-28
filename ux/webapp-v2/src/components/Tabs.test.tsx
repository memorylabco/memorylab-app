import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { Tabs } from './Tabs';

const filters = [
  { value: 'all', label: 'All', count: 42 },
  { value: 'due', label: 'Due', count: 8 },
  { value: 'cards', label: 'Has cards', count: 31 },
];

function DeckFilter() {
  const [filter, setFilter] = useState('all');
  return (
    <Tabs label="Filter notes" tabs={filters} value={filter} onValueChange={setFilter}>
      <p>Showing {filter}</p>
    </Tabs>
  );
}

describe('Tabs', () => {
  it('names the tab list and shows each tab with its count', () => {
    render(<DeckFilter />);

    expect(screen.getByRole('tablist', { name: 'Filter notes' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'All 42' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel', { name: 'All 42' })).toHaveTextContent('Showing all');
  });

  it('switches the panel to the tab clicked', async () => {
    const user = userEvent.setup();
    render(<DeckFilter />);

    await user.click(screen.getByRole('tab', { name: 'Due 8' }));

    expect(screen.getByRole('tab', { name: 'Due 8' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'All 42' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tabpanel', { name: 'Due 8' })).toHaveTextContent('Showing due');
  });

  it('moves between tabs with the arrow keys', async () => {
    const user = userEvent.setup();
    render(<DeckFilter />);

    await user.tab();
    await user.keyboard('{ArrowRight}{ArrowRight}');

    expect(screen.getByRole('tab', { name: 'Has cards 31' })).toHaveFocus();
    expect(screen.getByRole('tab', { name: 'Has cards 31' })).toHaveAttribute('aria-selected', 'true');
  });
});
