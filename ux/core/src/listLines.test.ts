import { expect, it } from 'vitest';

import { numberedListTokenizer } from './noteMarkdown';

// TipTap's own tokenizer reads all it is given, so what follows a list costs time for every list above it.
it('reads a numbered list from its own lines, whatever follows it', () => {
  const given: string[] = [];
  const read = numberedListTokenizer((src) => {
    given.push(src);
    return undefined;
  });
  const lexer = { inlineTokens: () => [], blockTokens: () => [] };

  read('1. a\n\n   more\n2. b\n\nAfter\n\n1. another', [], lexer);
  read('1. a\nstill a\n\n- not a number', [], lexer);
  read('1. a', [], lexer);

  expect(given.map((src) => src.trimEnd())).toEqual(['1. a\n\n   more\n2. b', '1. a\n   still a', '1. a']);
});
