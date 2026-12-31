import { expect, test } from 'vitest';

import type { ContentDocument } from './contentDocument';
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

test('the kept note gains the other note’s text after a blank line and both notes’ tags, and keeps the rest of its own', () => {
  expect(mergedNote(kept, repeat)).toEqual({
    ...kept,
    content: 'Reviews spread out over time.\n\nSpreading reviews out beats cramming.',
    tags: ['memory', 'study', 'learning'],
    mergedNoteIds: ['newer'],
  });
});

test('a note with no text adds nothing, and a kept note with none takes the other’s text alone', () => {
  expect(mergedNote(kept, { ...repeat, content: '  ' }).content).toBe('Reviews spread out over time.');
  expect(mergedNote({ ...kept, content: '' }, repeat).content).toBe('Spreading reviews out beats cramming.');
  expect(mergedNote({ ...kept, content: undefined }, { ...repeat, content: undefined }).content).toBe('');
});

test('tags that are not a list count as none', () => {
  expect(mergedNote({ ...kept, tags: undefined }, repeat).tags).toEqual(['study', 'learning']);
  expect(mergedNote(kept, { ...repeat, tags: 'study' }).tags).toEqual(['memory', 'study']);
});

test('a link either note has to the other becomes its text, as the kept note can’t link to itself', () => {
  const merged = mergedNote(
    { ...kept, content: 'See [[newer|Spacing effect]].' },
    { ...repeat, content: 'Repeats [[older|Spaced repetition]], and [[other|Retrieval]].' },
  );

  expect(merged.content).toBe('See Spacing effect.\n\nRepeats Spaced repetition, and [[other|Retrieval]].');
});

test('each merge into a note is recorded once, after the ones before it', () => {
  const once = mergedNote({ ...kept, mergedNoteIds: ['first'] }, repeat);

  expect(once.mergedNoteIds).toEqual(['first', 'newer']);
  expect(mergedNote(once, repeat).mergedNoteIds).toEqual(['first', 'newer']);
});
