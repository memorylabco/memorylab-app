import { expect, test } from 'vitest';

import { textHash } from './deckSuggestions';

test('an edited note has a different hash, and the same text always has the same one', () => {
  const hash = textHash({ title: 'ATP yield', content: 'Roughly 30 ATP.' });

  expect(textHash({ title: 'ATP yield', content: 'Roughly 30 ATP.' })).toBe(hash);
  expect(textHash({ title: 'ATP yield', content: 'Roughly 32 ATP.' })).not.toBe(hash);
  expect(textHash({ title: 'ATP yield Roughly', content: '30 ATP.' })).not.toBe(hash);
});
