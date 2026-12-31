import { saveSession } from '../auth/session';
import { openAppDatabase } from '../storage/appDatabase';
import { finishFirstSync } from '../sync/firstSync';
import { user } from './fakes';

/** A phone the user signed in on before, which has finished its first sync of the account. */
export async function signedIn() {
  await syncedBefore();
  return saveSession({ user, idToken: 'stored-id-token', refreshToken: 'stored-refresh-token', expiresAt: Date.now() + 60 * 60 * 1000 });
}

export async function syncedBefore(userId = user.id) {
  finishFirstSync(await openAppDatabase(), userId);
}
