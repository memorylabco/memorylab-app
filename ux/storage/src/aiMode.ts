import { aiModeOf, type AiMode } from '@memorylab/core';

import { changeSettings, settings } from './content';
import type { Database } from './database';

export function aiMode(db: Database, userId: string): AiMode {
  return aiModeOf(settings(db, userId));
}

export function changeAiMode(db: Database, userId: string, mode: AiMode) {
  return changeSettings(db, userId, {});
}
