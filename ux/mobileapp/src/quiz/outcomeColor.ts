import type { Outcome } from '@memorylab/agent/quiz';

import type { Colors } from '@/theme';

export function outcomeColor(colors: Colors, outcome: Outcome) {
  return { right: colors.success, partly: colors.link, missed: colors.danger, skipped: colors.secondary }[outcome];
}
