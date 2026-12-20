import { describe, it, expect } from 'vitest';
import { connection, type SavedConnection } from './connections';
import type { ContentDocument } from './contentDocument';
import { pickExercise, type Exercise } from './exercises';
import { reviewDocument, type SavedReview } from './reviewLog';
import type { ReviewRating } from './reviewRating';

// Months count from 0, so 10 is November.
const day = (date: number) => new Date(2026, 10, date, 9);

const note = (id: string, fields: Partial<ContentDocument> = {}) => ({ id, ...fields });
const withCards = note('due', { flashcard: { front: 'Q', back: 'A' }, cloze: { text: 'A {{gap}}' } });

const recall: Exercise = { kind: 'recall' };
const relate = (connectionId: string): Exercise => ({ kind: 'relate', connectionId });

const review = (rating: ReviewRating, date: number, exercise: Exercise = recall, noteId = 'due'): SavedReview => ({
  ...reviewDocument('uid-1', noteId, rating, day(date), exercise),
  _deleted: false,
});

/** Reviews of the note on consecutive days from 1 November, asking recall unless given. */
const ratings = (...asked: (ReviewRating | [ReviewRating, Exercise])[]) =>
  asked.map((entry, index) => (Array.isArray(entry) ? review(entry[0], index + 1, entry[1]) : review(entry, index + 1)));

const linked = (neighbour: string, fields: Partial<SavedConnection> = {}): SavedConnection => ({
  ...connection('uid-1', { fromNoteId: neighbour, toNoteId: 'due', relation: 'causes' }),
  createdAt: 0,
  updatedAt: 0,
  _deleted: false,
  ...fields,
});

// Every note but the due one is a neighbour that can be shown.
const pick = (due: Parameters<typeof pickExercise>[0], reviews: SavedReview[], connections: Parameters<typeof pickExercise>[2]) =>
  pickExercise(due, reviews, connections, (id) => note(id));

const toA = linked('a');
const toB = linked('b');
const toC = linked('c');

describe('pickExercise', () => {
  describe('on its own', () => {
    it('asks a note never reviewed to recall it', () => {
      expect(pick(note('due'), [], [])).toEqual(recall);
    });

    it("asks a note never reviewed its flashcard first, then its cloze, where it has them", () => {
      expect(pick(withCards, [], [])).toEqual({ kind: 'flashcard' });
      expect(pick(note('due', { cloze: { text: 'A {{gap}}' } }), [], [])).toEqual({ kind: 'cloze' });
    });

    it('asks the single-note kind asked least recently', () => {
      const asked = ratings(['Easy', { kind: 'flashcard' }], ['Hard', { kind: 'cloze' }], ['Easy', recall]);

      expect(pick(withCards, asked, [])).toEqual({ kind: 'explain' });
      expect(pick(withCards, [...asked, review('Hard', 4, { kind: 'explain' })], [])).toEqual({ kind: 'flashcard' });
    });

    it('rotates between recall and explain for a note with no flashcard or cloze', () => {
      expect(pick(note('due'), ratings('Easy'), [])).toEqual({ kind: 'explain' });
      expect(pick(note('due'), ratings('Easy', ['Easy', { kind: 'explain' }]), [])).toEqual(recall);
    });

    it('asks a note on its own until its last two ratings were Easy', () => {
      expect(pick(note('due'), ratings('Easy'), [toA]).kind).not.toBe('relate');
      expect(pick(note('due'), ratings('Easy', 'Hard'), [toA]).kind).not.toBe('relate');
      expect(pick(note('due'), ratings('Hard', 'Easy'), [toA]).kind).not.toBe('relate');
    });

    it('asks a note on its own again after a Hard or Forgot rating', () => {
      for (const rating of ['Hard', 'Forgot'] as const) {
        const asked = ratings('Easy', 'Easy', ['Easy', relate(toA.id)], ['Easy', relate(toA.id)], rating);

        expect(pick(note('due'), asked, [toA]).kind).not.toBe('relate');
      }
    });

    it("doesn't look up a connection's other note until the note's last two ratings were Easy", () => {
      const lookedUp: string[] = [];

      pickExercise(note('due'), ratings('Easy', 'Hard'), [toA, toB], (id) => {
        lookedUp.push(id);
        return note(id);
      });

      expect(lookedUp).toEqual([]);
    });

    it('asks a note with no applied connection on its own, its flashcard and cloze included, however well it is known', () => {
      const asked = ratings(['Easy', { kind: 'flashcard' }], ['Easy', recall], ['Easy', { kind: 'explain' }]);

      expect(pick(withCards, asked, [])).toEqual({ kind: 'cloze' });
    });

    it('never asks through a connection waiting in "To check", outdated, removed or deleted', () => {
      const unusable = [
        linked('a', { state: 'toCheck' }),
        linked('b', { state: 'outdated' }),
        linked('c', { state: 'removed' }),
        linked('d', { _deleted: true }),
      ];

      expect(pick(note('due'), ratings('Easy', 'Easy'), unusable).kind).not.toBe('relate');
    });

    it('never asks through a connection whose other note is deleted, archived or not on this device', () => {
      const neighbours = new Map([
        ['a', note('a', { _deleted: true })],
        ['b', note('b', { isArchived: true })],
      ]);

      const picked = pickExercise(note('due'), ratings('Easy', 'Easy'), [toA, toB, toC], (id) => neighbours.get(id));

      expect(picked.kind).not.toBe('relate');
    });

    it("never asks through a connection between two other notes", () => {
      const elsewhere = connection('uid-1', { fromNoteId: 'a', toNoteId: 'b' });

      expect(pick(note('due'), ratings('Easy', 'Easy'), [elsewhere]).kind).not.toBe('relate');
    });
  });

  describe('through a connection', () => {
    it('asks a note through its applied connection once its last two ratings were Easy', () => {
      expect(pick(note('due'), ratings('Easy', 'Easy'), [toA])).toEqual(relate(toA.id));
      expect(pick(note('due'), ratings('Forgot', 'Hard', 'Easy', 'Easy'), [toA])).toEqual(relate(toA.id));
    });

    it('asks through a connection whose other note can be shown, passing over one whose other note cannot', () => {
      const neighbours = new Map([
        ['a', note('a', { _deleted: true })],
        ['b', note('b', { isArchived: true })],
        ['c', note('c')],
      ]);

      const picked = pickExercise(note('due'), ratings('Easy', 'Easy'), [toA, toB, toC], (id) => neighbours.get(id));

      expect(picked).toEqual(relate(toC.id));
    });

    it('asks through a connection whichever end of it the note is', () => {
      const fromDue = connection('uid-1', { fromNoteId: 'due', toNoteId: 'a' });

      expect(pick(note('due'), ratings('Easy', 'Easy'), [fromDue])).toEqual(relate(fromDue.id));
    });

    it('asks through the connection asked least recently, one never asked first', () => {
      const asked = ratings('Easy', 'Easy', ['Easy', relate(toB.id)], ['Easy', relate(toA.id)]);

      expect(pick(note('due'), asked, [toA, toB, toC])).toEqual(relate(toC.id));
      expect(pick(note('due'), [...asked, review('Easy', 5, relate(toC.id))], [toA, toB, toC])).toEqual(relate(toB.id));
    });

    it('keeps asking through connections while every rating is Easy', () => {
      const asked = ratings('Easy', 'Easy', ['Easy', relate(toA.id)], ['Easy', relate(toA.id)]);

      expect(pick(note('due'), asked, [toA])).toEqual(relate(toA.id));
    });

    it('reads ratings in the order they were made, whatever order the reviews come in', () => {
      const asked = ratings('Hard', 'Easy', 'Easy').reverse();

      expect(pick(note('due'), asked, [toA])).toEqual(relate(toA.id));
      expect(pick(note('due'), ratings('Easy', 'Easy', 'Hard').reverse(), [toA]).kind).not.toBe('relate');
    });

    it('reads ratings in the order they were made, not by the dates they were saved with', () => {
      const made = (rating: ReviewRating, date: string, reviewedAt: string): SavedReview => ({
        ...review(rating, 1),
        id: `review-due-${date}`,
        date,
        reviewedAt,
      });
      // The second was rated in Los Angeles, where it was still 17 November.
      const asked = [
        made('Hard', '2026-11-18', '2026-11-18T04:00:00.000Z'),
        made('Easy', '2026-11-17', '2026-11-18T05:00:00.000Z'),
        made('Easy', '2026-11-19', '2026-11-19T09:00:00.000Z'),
      ];

      expect(pick(note('due'), asked, [toA])).toEqual(relate(toA.id));
    });

    it('reads only the note’s own reviews that are not deleted', () => {
      const others = [review('Easy', 1, recall, 'other'), review('Easy', 2, recall, 'other')];
      const deleted = { ...review('Hard', 3), _deleted: true };

      expect(pick(note('due'), [...others, review('Easy', 2)], [toA]).kind).not.toBe('relate');
      expect(pick(note('due'), [...ratings('Easy', 'Easy'), deleted], [toA])).toEqual(relate(toA.id));
    });

    it('counts the ratings of reviews saved before exercises were recorded', () => {
      const old = ratings('Easy', 'Easy').map(({ exercise: _, connectionId: __, ...rest }) => rest);

      expect(pick(note('due'), old, [toA])).toEqual(relate(toA.id));
    });
  });
});
