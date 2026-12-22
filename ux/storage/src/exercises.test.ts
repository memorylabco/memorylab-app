import type { SchedulingSettings } from '@memorylab/core';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { saveConnection } from './connections';
import { archiveNote, createDocument, deleteDocument, saveRating } from './content';
import type { Database } from './database';
import { cardExercises } from './exercises';
import { openDatabase } from './test/nodeDatabase';

const alice = 'alice';
const bob = 'bob';
const settings: SchedulingSettings = { targetRecall: 0.9, longestGapDays: 365, forgotButton: false };

let db: Database;
let opened = 0;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 2, 10, 9, 0) });
  db = openDatabase(`exercises-${++opened}.db`);
});

afterEach(() => {
  vi.useRealTimers();
});

function note(id: string, fields: Record<string, unknown> = {}, userId = alice) {
  return createDocument(db, { id, userId, contentType: 'note', title: id, content: '', ...fields });
}

/** Rated Easy on each of the two days before today, so it is known well. */
function knownWell(noteId: string, userId = alice) {
  saveRating(db, userId, noteId, 'Easy', { kind: 'recall' }, settings, new Date(2026, 2, 8, 9, 0));
  saveRating(db, userId, noteId, 'Easy', { kind: 'explain' }, settings, new Date(2026, 2, 9, 9, 0));
}

const kinds = (cards: ReturnType<typeof cardExercises>) => cards.map((card) => [card.note.id, card.exercise]);

test('gives each stored note, in the order asked, the exercise its reviews call for, leaving out a note not stored', () => {
  note('flashcard', { flashcard: { front: 'What makes ATP?', back: 'Mitochondria' } });
  note('plain');
  note('asked-to-recall');
  saveRating(db, alice, 'asked-to-recall', 'Hard', { kind: 'recall' }, settings, new Date(2026, 2, 9, 9, 0));

  const cards = cardExercises(db, alice, ['plain', 'missing', 'asked-to-recall', 'flashcard']);

  expect(kinds(cards)).toEqual([
    ['plain', { kind: 'recall' }],
    ['asked-to-recall', { kind: 'explain' }],
    ['flashcard', { kind: 'flashcard' }],
  ]);
});

test('asks a note known well through its applied connection, with the connection and the note at its other end', () => {
  note('spaced-repetition', { title: 'Spaced repetition' });
  note('forgetting-curve', { title: 'Forgetting curve' });
  const saved = saveConnection(db, alice, {
    fromNoteId: 'forgetting-curve',
    toNoteId: 'spaced-repetition',
    relation: 'causes',
    toQuestion: 'The forgetting curve: what technique does it lead to?',
    madeBy: 'ai',
  });
  knownWell('spaced-repetition');

  const [card] = cardExercises(db, alice, ['spaced-repetition']);

  expect(card).toEqual({
    note: expect.objectContaining({ id: 'spaced-repetition' }),
    exercise: { kind: 'relate', connectionId: saved.id },
    connection: expect.objectContaining({ id: saved.id, toQuestion: 'The forgetting curve: what technique does it lead to?' }),
    neighbour: expect.objectContaining({ id: 'forgetting-curve', title: 'Forgetting curve' }),
  });
});

test('asks a note known well on its own when its only connection is to check, removed, or to a note archived, deleted or never synced', () => {
  note('due');
  note('to-check');
  note('removed');
  note('archived');
  note('deleted');
  saveConnection(db, alice, { fromNoteId: 'due', toNoteId: 'to-check', madeBy: 'ai', state: 'toCheck' });
  saveConnection(db, alice, { fromNoteId: 'removed', toNoteId: 'due', state: 'removed' });
  saveConnection(db, alice, { fromNoteId: 'due', toNoteId: 'archived' });
  saveConnection(db, alice, { fromNoteId: 'due', toNoteId: 'deleted' });
  saveConnection(db, alice, { fromNoteId: 'due', toNoteId: 'never-synced' });
  archiveNote(db, alice, 'archived');
  deleteDocument(db, alice, 'deleted');
  knownWell('due');

  expect(kinds(cardExercises(db, alice, ['due']))).toEqual([['due', { kind: 'recall' }]]);
});

test("asks a note known well on its own when only another account has a connection to it", () => {
  note('due');
  note('neighbour');
  note('due', {}, bob);
  note('neighbour', {}, bob);
  saveConnection(db, bob, { fromNoteId: 'due', toNoteId: 'neighbour' });
  knownWell('due');

  expect(kinds(cardExercises(db, alice, ['due']))).toEqual([['due', { kind: 'recall' }]]);
});

test("asks a connected note on its own when only another account's reviews rated it Easy", () => {
  note('due');
  note('neighbour');
  note('due', {}, bob);
  saveConnection(db, alice, { fromNoteId: 'due', toNoteId: 'neighbour' });
  knownWell('due', bob);

  expect(kinds(cardExercises(db, alice, ['due']))).toEqual([['due', { kind: 'recall' }]]);
});
