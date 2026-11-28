import { beforeEach, expect, it } from 'vitest';

import { clearDeckSuggestions, hashOf, readSuggestions, saveSuggestion } from './cache';

beforeEach(() => {
  localStorage.clear();
});

it("keeps each user's suggestions apart, and clearing one user's leaves the other's", () => {
  const hash = hashOf({ title: 'ATP yield', content: 'Roughly 30 ATP.' });
  saveSuggestion('ada', 'n1', { hash, deckId: 'cells' }, new Set(['n1']));
  saveSuggestion('bo', 'n1', { hash, deckId: 'spanish' }, new Set(['n1']));

  expect(readSuggestions('ada').n1?.deckId).toBe('cells');
  clearDeckSuggestions('ada');

  expect(readSuggestions('ada')).toEqual({});
  expect(readSuggestions('bo').n1?.deckId).toBe('spanish');
});

it('gives an edited note a different hash', () => {
  expect(hashOf({ title: 'ATP yield', content: 'Roughly 30 ATP.' })).not.toBe(
    hashOf({ title: 'ATP yield', content: 'Roughly 32 ATP.' }),
  );
});
