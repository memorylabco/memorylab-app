import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Button } from './Button';
import { Menu, MenuItem, MenuRadioGroup, MenuRadioItem, MenuSeparator } from './Menu';

function DeckOptions({ onRename = () => {}, onDelete = () => {} }) {
  const [topic, setTopic] = useState('bio');
  return (
    <>
      <Menu trigger={<Button aria-label="Deck options">⋯</Button>}>
        <MenuItem onClick={onRename}>Rename</MenuItem>
        <MenuSeparator />
        <MenuRadioGroup label="Topic" value={topic} onValueChange={setTopic}>
          <MenuRadioItem value="bio">Biology</MenuRadioItem>
          <MenuRadioItem value="hist">History</MenuRadioItem>
        </MenuRadioGroup>
        <MenuSeparator />
        <MenuItem danger onClick={onDelete}>
          Delete deck…
        </MenuItem>
      </Menu>
      <output>{topic}</output>
    </>
  );
}

describe('Menu', () => {
  it('opens from its button and runs the chosen item, then closes', async () => {
    const user = userEvent.setup();
    const onRename = vi.fn();
    render(<DeckOptions onRename={onRename} />);

    await user.click(screen.getByRole('button', { name: 'Deck options' }));
    expect(await screen.findByRole('menu')).toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: 'Rename' }));

    expect(onRename).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
  });

  it('is worked with the keyboard, and Escape returns focus to its button', async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn();
    render(<DeckOptions onDelete={onDelete} />);
    const trigger = screen.getByRole('button', { name: 'Deck options' });

    trigger.focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Rename' })).toHaveFocus());
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();

    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Rename' })).toHaveFocus());
    await user.keyboard('{End}{Enter}');
    expect(onDelete).toHaveBeenCalledOnce();
  });

  it('checks one radio item at a time', async () => {
    const user = userEvent.setup();
    render(<DeckOptions />);

    await user.click(screen.getByRole('button', { name: 'Deck options' }));
    expect(await screen.findByRole('menuitemradio', { name: 'Biology' })).toHaveAttribute('aria-checked', 'true');
    await user.click(screen.getByRole('menuitemradio', { name: 'History' }));

    expect(screen.getByRole('status')).toHaveTextContent('hist');
    expect(screen.getByRole('menuitemradio', { name: 'History' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('menuitemradio', { name: 'Biology' })).toHaveAttribute('aria-checked', 'false');
  });
});
