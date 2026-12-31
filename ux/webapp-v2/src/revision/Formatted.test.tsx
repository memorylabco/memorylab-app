import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Formatted } from './Formatted';

describe('a card showing markdown', () => {
  it.each([
    ['a table', '| A | B |\n| - | - |\n| X | Y |'],
    ['a table on a numbered item’s first line', '1. | A | B |\n   | - | - |\n   | X | Y |'],
    ['a table in a numbered item', '1. Letters\n\n   | A | B |\n   | - | - |\n   | X | Y |'],
  ])('shows each cell of %s', (_, markdown) => {
    const { container } = render(<Formatted markdown={markdown} className="card" />);

    for (const cell of ['A', 'B', 'X', 'Y']) expect(container.textContent).toContain(cell);
  });
});
