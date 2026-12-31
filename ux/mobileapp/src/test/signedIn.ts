import { completeOnboarding, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { and, eq } from 'drizzle-orm';

import { saveSession } from '../auth/session';
import { markReminderOffered } from '../reminders/reminderOffered';
import { openAppDatabase } from '../storage/appDatabase';
import { finishFirstSync } from '../sync/firstSync';
import { forgetAllWriting } from '../writing/keptWriting';
import { contentServer, user } from './fakes';

/**
 * A phone the user signed in on before, which has finished its first sync of the account, with nothing left half
 * written. The account has completed onboarding unless `onboarded` is false, and the phone has offered the daily reminder unless `reminderOffered` is false.
 */
export async function signedIn({ onboarded: done = true, reminderOffered = true } = {}) {
  const db = await openAppDatabase();
  finishFirstSync(db, user.id);
  forgetAllWriting(db, user.id);
  if (done) onboarded(db);
  if (reminderOffered) await markReminderOffered();
  return saveSession({ user, idToken: 'stored-id-token', refreshToken: 'stored-refresh-token', expiresAt: Date.now() + 60 * 60 * 1000 });
}

export async function syncedBefore(userId = user.id) {
  const db = await openAppDatabase();
  finishFirstSync(db, userId);
  onboarded(db, userId);
  await markReminderOffered();
}

/** Saves the account's completed onboarding on the phone as if pulled, so it has nothing to push. */
export function onboarded(db: Database, userId = user.id) {
  const { id } = completeOnboarding(db, userId);
  db.update(content)
    .set({ pendingPush: false })
    .where(and(eq(content.userId, userId), eq(content.id, id)))
    .run();
}

/** The content API holding an account that completed onboarding on another device. */
export function onboardedServer() {
  const server = contentServer();
  server.save({ id: `settings-${user.id}`, contentType: 'settings', onboardingCompleted: true });
  return server;
}
