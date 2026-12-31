import { editedAtOf, schedulingSettings } from '@memorylab/core';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import {
  archiveNote,
  createDocument,
  getDocument,
  resumeRevising,
  saveRating,
  stopRevising,
  storePull,
  updateDocument,
} from './content';
import type { Database } from './database';
import { openDatabase } from './test/nodeDatabase';

const alice = 'alice';
const written = Date.parse('2026-03-01T09:00:00.000Z');
const later = Date.parse('2026-03-20T09:00:00.000Z');

let db: Database;
let opened = 0;

beforeEach(() => {
  vi.useFakeTimers({ now: written });
  db = openDatabase(`edited-${++opened}.db`);
  createDocument(db, {
    id: 'n1',
    userId: alice,
    contentType: 'note',
    title: 'Mitochondria',
    content: 'Makes ATP.',
    topicId: null,
    tags: ['cells'],
    reviewData: { nextReviewDate: new Date(later).toISOString() },
  });
  vi.setSystemTime(later);
});

afterEach(() => {
  vi.useRealTimers();
});

const rate = () => saveRating(db, alice, 'n1', 'Easy', { kind: 'recall' }, schedulingSettings());
const edited = () => editedAtOf(getDocument(db, alice, 'n1')!);

test.each([
  ['rating it', rate],
  ['rating it twice', () => [rate(), vi.advanceTimersByTime(60_000), rate()]],
  ['taking it out of revision', () => stopRevising(db, alice, 'n1')],
  ['putting it back in revision', () => resumeRevising(db, alice, 'n1')],
  ['archiving it', () => archiveNote(db, alice, 'n1')],
  ['saving the text it has', () => updateDocument(db, alice, 'n1', { title: 'Mitochondria', tags: ['cells'], flashcard: undefined })],
])('%s leaves when a note was edited, though its latest write moves', (_name, write) => {
  write();

  expect(edited()).toBe(written);
  expect(getDocument(db, alice, 'n1')!.updatedAt).toBeGreaterThanOrEqual(later);
});

test.each([
  [
    'flashcard without a hint, saved with an empty one',
    { flashcard: { front: 'What makes ATP?', back: 'Mitochondria' } },
    { flashcard: { hint: '', back: 'Mitochondria', front: 'What makes ATP?' } },
  ],
  [
    'cloze without its answers listed, saved with them',
    { cloze: { text: '{{Mitochondria}} make ATP.' } },
    { cloze: { title: '', text: '{{Mitochondria}} make ATP.', answers: ['Mitochondria'] } },
  ],
  ['note without tags, saved with none', { tags: undefined }, { tags: [] }],
])('saving again an imported %s leaves when the note was edited', (_name, imported, saved) => {
  updateDocument(db, alice, 'n1', imported);
  vi.advanceTimersByTime(60_000);

  updateDocument(db, alice, 'n1', saved);

  expect(edited()).toBe(later);
});

test.each([
  ['title', { title: 'Mitochondrion' }],
  ['text', { content: 'Makes most ATP.' }],
  ['deck', { topicId: 'cells' }],
  ['tags', { tags: ['cells', 'energy'] }],
  ['flashcard', { flashcard: { front: 'What makes ATP?', back: 'Mitochondria' } }],
  ['cloze', { cloze: { text: '{{Mitochondria}} make ATP.' } }],
  ['flashcard’s hint', { flashcard: { hint: 'An organelle.' } }],
  ['cloze’s title', { cloze: { title: 'Energy' } }],
])('changing its %s counts as an edit, before and after a rating', (_name, changes) => {
  rate();
  vi.advanceTimersByTime(60_000);

  updateDocument(db, alice, 'n1', changes);
  expect(edited()).toBe(later + 60_000);

  vi.advanceTimersByTime(60_000);
  rate();
  expect(edited()).toBe(later + 60_000);
});

test('a write by an app that keeps no edit time, such as v1, counts as an edit', () => {
  const rated = rate();
  const elsewhere = { ...rated, title: 'Renamed in v1', updatedAt: later + 60_000, serverEtag: '"2"' };

  storePull(db, alice, [elsewhere], { token: 't' });

  expect(edited()).toBe(later + 60_000);
});
