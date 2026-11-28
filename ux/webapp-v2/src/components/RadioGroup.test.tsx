import { deckSwatches } from '@memorylab/core';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { RadioGroup } from './RadioGroup';

function NotesOfDeletedDeck() {
  const [value, setValue] = useState('keep');
  return (
    <>
      <RadioGroup
        label="What happens to its 42 notes?"
        options={[
          { value: 'keep', label: 'Keep them', description: 'They move to Ungrouped in All notes.' },
          { value: 'delete', label: 'Delete them too', description: 'The notes are deleted on every device.' },
        ]}
        value={value}
        onValueChange={setValue}
      />
      <output>{value}</output>
    </>
  );
}

function DeckColour() {
  const [value, setValue] = useState<string>(deckSwatches[0].hex);
  return (
    <>
      <RadioGroup
        label="Colour"
        variant="swatches"
        options={deckSwatches.map((swatch) => ({ value: swatch.hex, label: swatch.name, color: swatch.hex }))}
        value={value}
        onValueChange={setValue}
      />
      <output>{value}</output>
    </>
  );
}

describe('RadioGroup', () => {
  it('names the group and each option, and describes each option', () => {
    render(<NotesOfDeletedDeck />);

    expect(screen.getByRole('radiogroup', { name: 'What happens to its 42 notes?' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Keep them' })).toHaveAccessibleDescription(
      'They move to Ungrouped in All notes.',
    );
    expect(screen.getByRole('radio', { name: 'Keep them' })).toHaveAttribute('aria-checked', 'true');
  });

  it('checks one option at a time', async () => {
    const user = userEvent.setup();
    render(<NotesOfDeletedDeck />);

    await user.click(screen.getByRole('radio', { name: 'Delete them too' }));

    expect(screen.getByRole('radio', { name: 'Delete them too' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'Keep them' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('status')).toHaveTextContent('delete');
  });

  it('names colour swatches by colour and moves through them with the arrow keys', async () => {
    const user = userEvent.setup();
    render(<DeckColour />);

    await user.tab();
    expect(screen.getByRole('radio', { name: 'Orange' })).toHaveFocus();
    await user.keyboard('{ArrowRight}{ArrowRight}');

    expect(screen.getByRole('radio', { name: 'Green' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('status')).toHaveTextContent(deckSwatches[2].hex);
  });
});
