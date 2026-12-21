import { aiModeOf, type AiMode, type ContentDocument } from '@memorylab/core';
import { eq } from 'drizzle-orm';

import { changeSettings, settings } from './content';
import type { Database } from './database';
import { content } from './schema';

export function aiMode(db: Database, userId: string): AiMode {
  return aiModeOf(settings(db, userId));
}

/** Changes only what the AI does with the notes made from now on. */
export function changeAiMode(db: Database, userId: string, mode: AiMode): ContentDocument {
  return changeSettings(db, userId, { aiMode: mode });
}

/** Each of the account's documents this device holds, by id, with when it was made. */
export type MadeHere = ReadonlyMap<string, unknown>;

/** Read before a device's first pull, when everything it holds of the account it made itself. */
export function madeHere(db: Database, userId: string): MadeHere {
  const rows = db.select({ id: content.id, document: content.document }).from(content).where(eq(content.userId, userId)).all();
  return new Map(rows.map((row) => [row.id, row.document.createdAt]));
}

/**
 * Saves Autopilot for a new account once this device's first pull has caught up: one the pull brought back nothing
 * of but what this device made, whose settings hold no mode yet. Returns the settings document it saved, if any.
 */
export function saveAutopilotForNewAccount(
  db: Database,
  userId: string,
  made: MadeHere,
  pulled: readonly ContentDocument[],
): ContentDocument | undefined {
  // Another device can save a document under the same id, such as the settings document's.
  const fromElsewhere = pulled.some((doc) => !made.has(doc.id) || made.get(doc.id) !== doc.createdAt);
  if (fromElsewhere || settings(db, userId)?.aiMode !== undefined) return undefined;
  return changeAiMode(db, userId, 'autopilot');
}
