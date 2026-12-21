import { describe, expect, it } from 'vitest';
import { aiModeOf } from './aiMode';

describe('aiModeOf', () => {
  it('reads Autopilot from settings that choose it', () => {
    expect(aiModeOf({ aiMode: 'autopilot' })).toBe('autopilot');
  });

  it('reads Copilot from settings that choose it', () => {
    expect(aiModeOf({ aiMode: 'copilot' })).toBe('copilot');
  });

  it('reads Copilot from an account with no settings, or settings without a mode, as the content API does', () => {
    expect(aiModeOf(undefined)).toBe('copilot');
    expect(aiModeOf(null)).toBe('copilot');
    expect(aiModeOf({ revisionNotesCount: 10 })).toBe('copilot');
  });

  it('reads Copilot from a mode it doesn’t know, as the content API does', () => {
    for (const aiMode of ['Autopilot', 'auto', '', true, 1, null, { mode: 'autopilot' }]) {
      expect(aiModeOf({ aiMode })).toBe('copilot');
    }
  });
});
