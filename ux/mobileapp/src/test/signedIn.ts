import { changeSettings, completeOnboarding, type Database } from '@memorylab/storage';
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
 * The person has said AI may be used, or answered as `useAi` says, where undefined is not asked yet.
 */
export async function signedIn(options: { onboarded?: boolean; reminderOffered?: boolean; useAi?: boolean } = {}) {
  const { onboarded: done = true, reminderOffered = true } = options;
  const useAi = 'useAi' in options ? options.useAi : true;
  const db = await openAppDatabase();
  finishFirstSync(db, user.id);
  forgetAllWriting(db, user.id);
  if (useAi !== undefined) pulled(db, user.id, changeSettings(db, user.id, { useAi }));
  if (done) onboarded(db);
  if (reminderOffered) await markReminderOffered();
  return saveSession({ user, idToken: 'stored-id-token', refreshToken: 'stored-refresh-token', expiresAt: Date.now() + 60 * 60 * 1000 });
}

export async function syncedBefore(userId = user.id) {
  const db = await openAppDatabase();
  finishFirstSync(db, userId);
  pulled(db, userId, changeSettings(db, userId, { useAi: true }));
  onboarded(db, userId);
  await markReminderOffered();
}

/** Saves the account's completed onboarding on the phone as if pulled, so it has nothing to push. */
export function onboarded(db: Database, userId = user.id) {
  pulled(db, userId, completeOnboarding(db, userId));
}

function pulled(db: Database, userId: string, { id }: { id: string }) {
  db.update(content)
    .set({ pendingPush: false })
    .where(and(eq(content.userId, userId), eq(content.id, id)))
    .run();
}

/** The content API holding an account that completed onboarding, and said AI may be used, on another device. */
export function onboardedServer() {
  const server = contentServer();
  server.save({ id: `settings-${user.id}`, contentType: 'settings', onboardingCompleted: true, useAi: true });
  return server;
}
