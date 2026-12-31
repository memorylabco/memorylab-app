import { describe, expect, it } from 'vitest';

import { gapNames } from './gapNames';

describe('gapNames', () => {
  it.each([
    [1, '1 day'],
    [12, '12 days'],
    [29, '29 days'],
    [30, '1 month'],
    [100, '3 months'],
    [334, '11 months'],
    [360, '1 year'],
    [365, '1 year'],
    [800, '2 years'],
  ])('names a gap of %i days as %s', (days, name) => {
    expect(gapNames({ Easy: days })).toEqual({ Easy: name });
  });

  it('names gaps that round to the same months in weeks', () => {
    expect(gapNames({ Hard: 77, Easy: 104 })).toEqual({ Hard: '11 weeks', Easy: '15 weeks' });
  });

  it('names gaps that round to the same years in months', () => {
    expect(gapNames({ Hard: 400, Easy: 520 })).toEqual({ Hard: '13 months', Easy: '17 months' });
  });

  it('names gaps either side of a year apart, though both are about a year', () => {
    expect(gapNames({ Hard: 350, Easy: 370 })).toEqual({ Hard: '50 weeks', Easy: '53 weeks' });
  });

  it('names gaps that round to the same weeks in days', () => {
    expect(gapNames({ Hard: 30, Easy: 31 })).toEqual({ Hard: '30 days', Easy: '31 days' });
  });

  it('leaves alone a gap that no other is mistaken for', () => {
    expect(gapNames({ Forgot: 1, Hard: 77, Easy: 104 }).Forgot).toBe('1 day');
    expect(gapNames({ Hard: 40, Easy: 100 })).toEqual({ Hard: '1 month', Easy: '3 months' });
  });

  it('names equal gaps the same', () => {
    expect(gapNames({ Hard: 365, Easy: 365 })).toEqual({ Hard: '1 year', Easy: '1 year' });
  });
});
