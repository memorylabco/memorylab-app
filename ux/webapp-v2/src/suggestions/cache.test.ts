import { textHash } from '@memorylab/storage';
import { beforeEach, expect, it } from 'vitest';

import { clearDeckSuggestions, readSuggestions, saveSuggestion } from './cache';

beforeEach(() => {
  localStorage.clear();
});

it("keeps each user's suggestions apart, and clearing one user's leaves the other's", () => {
  const hash = textHash({ title: 'ATP yield', content: 'Roughly 30 ATP.' });
  saveSuggestion('ada', 'n1', { hash, deckId: 'cells' }, new Set(['n1']));
  saveSuggestion('bo', 'n1', { hash, deckId: 'spanish' }, new Set(['n1']));

  expect(readSuggestions('ada').n1?.deckId).toBe('cells');
  clearDeckSuggestions('ada');

  expect(readSuggestions('ada')).toEqual({});
  expect(readSuggestions('bo').n1?.deckId).toBe('spanish');
});
