import { describe, expect, it } from 'vitest';

import { mayUseAi } from './aiUse';

describe('mayUseAi', () => {
  it('is true for someone who said yes', () => {
    expect(mayUseAi({ useAi: true })).toBe(true);
  });

  it('is false for someone who said no', () => {
    expect(mayUseAi({ useAi: false })).toBe(false);
  });

  it('is true for someone who was never asked', () => {
    expect(mayUseAi(undefined)).toBe(true);
    expect(mayUseAi(null)).toBe(true);
    expect(mayUseAi({ aiMode: 'copilot' })).toBe(true);
  });
});
