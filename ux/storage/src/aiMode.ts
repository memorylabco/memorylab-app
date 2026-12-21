import { aiModeOf, type AiMode, type ContentDocument } from '@memorylab/core';
import { and, eq } from 'drizzle-orm';

import { changeSettings, settings, syncCheckpoint } from './content';
import type { Database } from './database';
import { content } from './schema';

export function aiMode(db: Database, userId: string): AiMode {
  return aiModeOf(settings(db, userId));
}

/** Changes only what the AI does with the notes made from now on. */
export function changeAiMode(db: Database, userId: string, mode: AiMode): ContentDocument {
  return changeSettings(db, userId, { aiMode: mode });
}

/**
 * Saves Autopilot for a new account, before this device's first push: one the server holds no document of, deleted
 * ones included, when this device has never pulled and its settings hold no mode. `serverHoldsAny` asks the server.
 * The settings it saves are no later than before, so another device's copy wins a conflict with them.
 */
export async function saveAutopilotForNewAccount(
  db: Database,
  userId: string,
  serverHoldsAny: () => Promise<boolean>,
  stopped: () => boolean = () => false,
): Promise<ContentDocument | undefined> {
  const chosen = () => settings(db, userId)?.aiMode !== undefined;
  if (syncCheckpoint(db, userId) !== undefined || chosen()) return undefined;
  const holdsAny = await serverHoldsAny();
  // A mode can be chosen while the server answers.
  if (holdsAny || stopped() || chosen()) return undefined;
  const updatedAt = settings(db, userId)?.updatedAt ?? 0;
  const saved = { ...changeAiMode(db, userId, 'autopilot'), updatedAt };
  db.update(content)
    .set({ document: saved })
    .where(and(eq(content.userId, userId), eq(content.id, saved.id)))
    .run();
  return saved;
}
