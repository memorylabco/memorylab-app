import { describe, expect, test } from 'vitest';

import type { ContentDocument } from './contentDocument';
import { untouchedDraft } from './draftedCard';
import { mergedNote } from './merges';

const note = (id: string, fields: Record<string, unknown>): ContentDocument => ({
  id,
  userId: 'alice',
  contentType: 'note',
  createdAt: 1000,
  updatedAt: 2000,
  _deleted: false,
  ...fields,
});

const kept = note('older', {
  title: 'Spaced repetition',
  content: 'Reviews spread out over time.',
  tags: ['memory', 'study'],
  topicId: 'deck-1',
  referenceId: 'book-1',
  flashcard: { front: 'What is spaced repetition?', back: 'Reviews spread out over time.' },
  reviewData: { nextReviewDate: '2026-03-04T00:00:00.000Z', stability: 3 },
});

const repeat = note('newer', {
  title: 'Spacing effect',
  content: 'Spreading reviews out beats cramming.',
  tags: ['study', 'learning'],
  topicId: 'deck-2',
  referenceId: 'article-2',
  cloze: { text: '{{c1::Spreading}} reviews out beats cramming.' },
  reviewData: { nextReviewDate: '2026-03-02T00:00:00.000Z', stability: 1 },
});

test('the kept note gains the other note’s title and text after a blank line and both notes’ tags, and keeps the rest of its own', () => {
  expect(mergedNote(kept, { ...repeat, cloze: undefined })).toEqual({
    ...kept,
    content: 'Reviews spread out over time.\n\nSpacing effect\n\nSpreading reviews out beats cramming.',
    tags: ['memory', 'study', 'learning'],
    mergedNotes: [{ id: 'newer', title: 'Spacing effect', content: 'Spreading reviews out beats cramming.', tags: ['study', 'learning'] }],
  });
});

test('the other note’s title is left out when it is the kept note’s but for case, spacing and punctuation', () => {
  const merged = mergedNote(kept, { ...repeat, title: '  spaced-repetition! ' });

  expect(merged.content).toBe('Reviews spread out over time.\n\nSpreading reviews out beats cramming.');
  expect(mergedNote(kept, { ...repeat, title: '  ' }).content).toBe(merged.content);
});

test.each([
  ['C', 'C++'],
  ['दिन', 'दीन'],
  ['Sun', '☀️'],
])('the other note’s title is added when it differs from %s by more than case, spacing and punctuation: %s', (keptTitle, title) => {
  expect(mergedNote({ ...kept, title: keptTitle }, { ...repeat, title }).content).toBe(
    `Reviews spread out over time.\n\n${title}\n\nSpreading reviews out beats cramming.`,
  );
});

test('a note with no text adds only its title, and a kept note with none takes the other’s alone', () => {
  const same = { ...repeat, title: 'Spaced repetition' };
  expect(mergedNote(kept, { ...repeat, content: '  ' }).content).toBe('Reviews spread out over time.\n\nSpacing effect');
  expect(mergedNote(kept, { ...same, content: '  ' }).content).toBe('Reviews spread out over time.');
  expect(mergedNote({ ...kept, content: '' }, same).content).toBe('Spreading reviews out beats cramming.');
  expect(mergedNote({ ...kept, content: undefined }, { ...same, content: undefined }).content).toBe('');
});

test('the kept note takes a card of a kind it has none of', () => {
  const merged = mergedNote(kept, repeat);
  expect(merged).toMatchObject({ flashcard: kept.flashcard, cloze: repeat.cloze });
  expect(merged.content).toBe('Reviews spread out over time.\n\nSpacing effect\n\nSpreading reviews out beats cramming.');

  const flashcard = { front: 'What beats cramming?', back: 'Spacing reviews out.' };
  expect(mergedNote({ ...kept, flashcard: { hint: 'Only a hint' } }, { ...repeat, flashcard }).flashcard).toEqual(flashcard);
});

test('a formula blanked in the other note’s cloze is added as the formula, with no braces left over', () => {
  const merged = mergedNote({ ...kept, cloze: { text: 'Reviews are {{spread}} out.' } }, { ...repeat, cloze: { text: 'Half is {{$\\frac{1}{2}$}}.' } });

  expect(merged.content).toContain('Half is **$\\frac{1}{2}$**.');
});

test('a card of a kind both notes have stays the kept note’s, and the other’s is added as text below its own', () => {
  const merged = mergedNote(
    { ...kept, cloze: { text: 'Reviews are {{spread}} out.' } },
    {
      ...repeat,
      flashcard: { front: 'What beats cramming?', back: 'Spacing reviews out.', hint: 'Not massing' },
      cloze: { title: 'Spacing', text: '{{Spreading}} reviews out beats {{cramming}}.' },
    },
  );

  expect(merged).toMatchObject({ flashcard: kept.flashcard, cloze: { text: 'Reviews are {{spread}} out.' } });
  expect(merged.content).toBe(
    [
      'Reviews spread out over time.',
      'Spacing effect',
      'Spreading reviews out beats cramming.',
      'Front: What beats cramming?',
      'Back: Spacing reviews out.',
      'Hint: Not massing',
      'Spacing',
      '**Spreading** reviews out beats **cramming**.',
    ].join('\n\n'),
  );
});

test('tags are merged each once, in any case, as the kept note spells them', () => {
  expect(mergedNote({ ...kept, tags: ['Memory'] }, { ...repeat, tags: ['memory', 'Study', 'study'] }).tags).toEqual(['Memory', 'Study']);
});

test('tags that are not a list count as none', () => {
  expect(mergedNote({ ...kept, tags: undefined }, repeat).tags).toEqual(['study', 'learning']);
  expect(mergedNote(kept, { ...repeat, tags: 'study' }).tags).toEqual(['memory', 'study']);
});

test('a link either note has to the other becomes its text, as the kept note can’t link to itself', () => {
  const merged = mergedNote(
    { ...kept, content: 'See [[newer|Spacing effect]].' },
    { ...repeat, title: 'Spaced repetition', content: 'Repeats [[older|Spaced repetition]], and [[other|Retrieval]].' },
  );

  expect(merged.content).toBe('See Spacing effect.\n\nRepeats Spaced repetition, and [[other|Retrieval]].');
});

test('each merge into a note is recorded with what it merged, after the ones before it', () => {
  const first = { id: 'first', title: 'First', content: 'Merged first.', tags: [] };

  const merged = mergedNote({ ...kept, mergedNotes: [first] }, repeat);

  expect(merged.mergedNotes).toEqual([
    first,
    { id: 'newer', title: repeat.title, content: repeat.content, tags: repeat.tags, cloze: repeat.cloze },
  ]);
});

test('a link in a table that either note has to the other becomes its text too', () => {
  const merged = mergedNote(
    { ...kept, content: '| See |\n| --- |\n| [[newer\\|Spacing]] and [[other\\|Other]] |' },
    { ...repeat, content: '| See |\n| --- |\n| [[older\\|Repetition]] |' },
  );

  expect(merged.content).toBe('| See |\n| --- |\n| Spacing and [[other\\|Other]] |\n\nSpacing effect\n\n| See |\n| --- |\n| Repetition |');
});

describe('a card the AI drafted', () => {
  const card = { front: 'What beats cramming?', back: 'Spreading reviews out.', hint: '' };
  const own = { front: 'What is the spacing effect?', back: 'Spreading reviews out beats cramming.', hint: '' };
  const drafted = { flashcard: card, draftedCard: { flashcard: card } };
  const plain = { ...repeat, cloze: undefined };
  const text = 'Reviews spread out over time.\n\nSpacing effect\n\nSpreading reviews out beats cramming.';

  test('is left out of the kept note when that has a card, rather than added to its text', () => {
    const merged = mergedNote(kept, { ...plain, ...drafted });

    expect(merged.flashcard).toEqual(kept.flashcard);
    expect(merged.content).toBe(text);
  });

  test('goes to a kept note with no card, where it is still a draft', () => {
    const merged = mergedNote({ ...kept, flashcard: undefined }, { ...plain, ...drafted });

    expect(merged.flashcard).toEqual(card);
    expect(untouchedDraft(merged)).toBe('flashcard');
  });

  test('on the kept note gives way to the other note’s own card of that kind', () => {
    const merged = mergedNote({ ...kept, ...drafted }, { ...plain, flashcard: own });

    expect(merged.flashcard).toEqual(own);
    expect(untouchedDraft(merged)).toBeUndefined();
    expect(merged.content).toBe(text);
  });
});
