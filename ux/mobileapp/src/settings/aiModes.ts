import type { AiMode } from '@memorylab/core';

export const aiModeNames: Record<AiMode, string> = { autopilot: 'Autopilot', copilot: 'Copilot' };

export const aiModeChoices = [
  { value: 'autopilot', label: aiModeNames.autopilot, description: 'AI files your new notes in a deck and tags them for you.' },
  {
    value: 'copilot',
    label: aiModeNames.copilot,
    description: 'AI suggests a deck and tags for your new notes, and asks before adding them.',
  },
] as const satisfies readonly { value: AiMode; label: string; description: string }[];
