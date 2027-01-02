import { expect, test } from 'vitest';

import { changedSubstantially, noteWords } from './noteWords';

test('a note in Chinese or Japanese, which put no spaces between words, counts each character', () => {
  expect(noteWords({ title: '画蛇添足', content: 'ATP合成' })).toEqual(['画', '蛇', '添', '足', 'atp', '合', '成']);
  expect(noteWords({ title: '', content: '植物はブドウ糖' })).toHaveLength(7);
});

test('a few more characters are a small change to a Chinese note, and a new sentence a large one', () => {
  const words = (content: string) => noteWords({ title: '画蛇添足', content });
  const before = words('比喻做了多余的事');

  expect(changedSubstantially(before, words('比喻做了多余的事情'))).toBe(false);
  expect(changedSubstantially(before, words('比喻做了多余的事，非但无益，反而不合适'))).toBe(true);
});
