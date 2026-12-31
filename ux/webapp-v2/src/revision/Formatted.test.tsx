import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Formatted } from './Formatted';

describe('a card showing markdown', () => {
  it.each([
    ['a table', '| A | B |\n| - | - |\n| X | Y |'],
    ['a table on a numbered item’s first line', '1. | A | B |\n   | - | - |\n   | X | Y |'],
    ['a table in a numbered item', '1. Letters\n\n   | A | B |\n   | - | - |\n   | X | Y |'],
  ])('shows %s as a table', (_, markdown) => {
    render(<Formatted markdown={markdown} className="card" />);

    expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['A', 'B']);
    expect(screen.getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['X', 'Y']);
  });
});
