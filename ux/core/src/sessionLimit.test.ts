import { describe, expect, it } from 'vitest';
import { sessionLimitOf, sessionSize } from './sessionLimit';

/** The notes a session holds of 40 available, with these settings saved. */
const held = (settings: Record<string, unknown> | null | undefined) => sessionSize(40, sessionLimitOf(settings));

describe('the notes a session holds', () => {
  it('is the number saved, or every note available when there are fewer', () => {
    expect(held({ revisionNotesCount: 15 })).toBe(15);
    expect(sessionSize(4, sessionLimitOf({ revisionNotesCount: 15 }))).toBe(4);
  });

  it('is every note available when 0, All due, is saved', () => {
    expect(held({ revisionNotesCount: 0 })).toBe(40);
  });

  it('is 10 with no settings, or settings without a number', () => {
    for (const settings of [undefined, null, {}, { revisionNotesCount: null }, { revisionNotesCount: '0' }]) {
      expect(held(settings)).toBe(10);
    }
  });
});

describe('sessionLimitOf', () => {
  it('reads a number below zero as All due, the same as 0', () => {
    expect(sessionLimitOf({ revisionNotesCount: -5 })).toBe(sessionLimitOf({ revisionNotesCount: 0 }));
  });
});
