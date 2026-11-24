import { describe, it, expect } from 'vitest';
import { byDueDate } from './reviewOrder';

const note = (id: string, nextReviewDate: string) => ({ id, reviewData: { nextReviewDate } });

describe('byDueDate', () => {
  it('orders notes by next review date, oldest first', () => {
    const notes = [
      note('a', '2026-03-01T00:00:00.000Z'),
      note('b', '2026-01-15T00:00:00.000Z'),
      note('c', '2026-02-01T00:00:00.000Z'),
    ];

    expect([...notes].sort(byDueDate).map((n) => n.id)).toEqual(['b', 'c', 'a']);
  });

  it('orders notes due at the same moment by id', () => {
    const notes = [note('b', '2026-01-15T00:00:00.000Z'), note('a', '2026-01-15T00:00:00.000Z')];

    expect([...notes].sort(byDueDate).map((n) => n.id)).toEqual(['a', 'b']);
  });
});
