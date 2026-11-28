import type { FirebaseAuth, SignedInUser } from '../auth/services';
import { clearDrafts } from '../notes/drafts';
import type { Storage } from '../storage/storage';
import { clearDeckSuggestions } from '../suggestions/cache';

/** What signing out needs: this browser's storage, the signed-in user and Firebase. */
export type Session = {
  storage: Storage;
  user: SignedInUser;
  firebase: Pick<FirebaseAuth, 'signOut'>;
  contentApiUrl: string;
};

/** What the browser keeps of a user outside storage, each cleared by user id; another such store joins this list. */
const keptOutsideStorage: ((userId: string) => void)[] = [clearDrafts, clearDeckSuggestions];

/** Clears what the browser keeps of a user outside storage, such as the editor's unsaved drafts. */
export function clearKeptOutsideStorage(userId: string) {
  for (const clear of keptOutsideStorage) clear(userId);
}

async function leave({ user, firebase }: Session) {
  clearKeptOutsideStorage(user.id);
  await firebase.signOut();
}

/** Deletes this browser's copy of the account, with any edits not yet sent, then signs out of every tab. */
export async function signOut(session: Session) {
  await session.storage.removeAccount(session.user.id);
  await leave(session);
}

function allSent(storage: Storage, userId: string, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal?.throwIfAborted();
    let done = false;
    const end = (error?: unknown) => {
      if (done) return;
      done = true;
      stop();
      signal?.removeEventListener('abort', aborted);
      if (error === undefined) resolve();
      else reject(error);
    };
    const aborted = () => end(signal?.reason);
    const check = () =>
      storage.read('syncStatus', userId).then(
        (status) => status.unsent === 0 && end(),
        (error: unknown) => end(error),
      );
    const stop = storage.onChange(check);
    signal?.addEventListener('abort', aborted);
    void check();
  });
}

/**
 * Signs out once every edit has reached the server, however long the connection takes to come back. Aborting the
 * signal stops waiting and leaves the account signed in.
 */
export async function sendThenSignOut(session: Session, signal?: AbortSignal) {
  const { storage, user } = session;
  storage.sync();
  for (;;) {
    await allSent(storage, user.id, signal);
    signal?.throwIfAborted();
    if (await storage.removeAccount(user.id, { ifSent: true })) break;
  }
  await leave(session);
}

/** Deletes the account on the server once sync has stopped, then signs out. */
export async function deleteAccount(session: Session) {
  const { storage, user, contentApiUrl } = session;
  // A push still on its way could otherwise land after the server has deleted everything.
  const resume = await storage.haltAccount(user.id);
  try {
    const response = await fetch(`${contentApiUrl}/account/delete`, {
      method: 'POST',
      headers: { 'X-USER-AUTH': await user.idToken() },
    });
    if (response.status !== 204) throw new Error(`Deleting the account failed with ${response.status}`);
  } catch (error) {
    await resume();
    throw error;
  }
  try {
    await signOut(session);
  } finally {
    await resume();
  }
}
