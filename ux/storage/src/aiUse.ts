import { mayUseAi as maySettingsUseAi, type ContentDocument } from '@memorylab/core';

import { changeSettings, settings } from './content';
import type { Database } from './database';

/** Whether the person let AI read their notes, or undefined when they were never asked. */
export function aiAnswer(db: Database, userId: string): boolean | undefined {
  const answer = settings(db, userId)?.useAi;
  return typeof answer === 'boolean' ? answer : undefined;
}

export function mayUseAi(db: Database, userId: string): boolean {
  return maySettingsUseAi(settings(db, userId));
}

export function answerAi(db: Database, userId: string, useAi: boolean): ContentDocument {
  return changeSettings(db, userId, { useAi });
}
