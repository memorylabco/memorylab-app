import { accountDeleted } from '../auth/remembered';
import type { FirebaseAuth, SignedInUser } from '../auth/services';
import { attempt, clearDrafts, draftPrefix } from '../notes/drafts';
import { clearForms, clearUnstored, formPrefix } from '../notes/unsavedForms';
import type { Storage } from '../storage/storage';
import { clearDeckSuggestions, suggestionPrefix } from '../suggestions/cache';
import { accountsLeft, markLeft } from './left';
import { unsavedWork, type Unsaved } from './unsaved';

/** What signing out needs: this browser's storage, the signed-in user and Firebase. */
export type Session = {
  storage: Storage;
  user: SignedInUser;
  firebase: Pick<FirebaseAuth, 'signOut'>;
  contentApiUrl: string;
};

/** What the browser keeps of a user outside storage, each cleared by user id; another such store joins these lists. */
const keptOutsideStorage: ((userId: string) => void)[] = [clearDrafts, clearForms, clearDeckSuggestions];
const keptUnder = [draftPrefix, formPrefix, suggestionPrefix];

type Entry = { key: string; value: string | null };

/** Every user's entries, whose keys each hold their user's id after the prefix. */
function keptNow(): Entry[] {
  const keys = attempt(() => Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index) ?? '')) ?? [];
  return keys
    .filter((key) => keptUnder.some((prefix) => key.startsWith(prefix)))
    .map((key) => ({ key, value: attempt(() => localStorage.getItem(key)) ?? null }));
}

const isOf = (key: string, userId: string) =>
  keptUnder.some((prefix) => key.startsWith(prefix) && key.slice(prefix.length).split('/')[0] === encodeURIComponent(userId));

/** The account that has left this browser, as far as this page knows, and that the entry with this key is of. */
export const leftOwnerOf = (key: string) => accountsLeft().find((userId) => isOf(key, userId));

/**
 * Clears what the accounts signed out of this browser still have in it outside storage, as the page one signed out
 * from can close before it sees all that other tabs wrote. Returns those accounts, or undefined where storage can't say.
 *
 * An account can be back, and writing in another tab, by the time a suspended page gets storage's answer, so only what
 * was there before it asked is cleared. One signing in again must have this done before storage has it back, and is
 * named by `signedIn`, as what it writes from then on is kept.
 */
export async function clearLeftBehind(storage: Storage, signedIn?: string): Promise<string[] | undefined> {
  const before = keptNow();
  const gone = await storage.read('signedOutAccounts').catch(() => undefined);
  for (const userId of gone ?? []) {
    if (userId !== signedIn) markLeft(userId);
    clearUnstored(userId);
    for (const { key, value } of before) {
      if (isOf(key, userId)) attempt(() => localStorage.getItem(key) === value && localStorage.removeItem(key));
    }
  }
  return gone;
}

/** Clears what the browser keeps of a user outside storage, such as the editor's unsaved drafts. */
export function clearKeptOutsideStorage(userId: string) {
  for (const clear of keptOutsideStorage) clear(userId);
}

/** Clears what the browser keeps outside storage of a user who has just left it, and keeps nothing more of theirs. */
export async function clearLeaving(storage: Storage, userId: string): Promise<{ isBack: boolean }> {
  markLeft(userId);
  const gone = await clearLeftBehind(storage);
  if (!gone) clearKeptOutsideStorage(userId);
  return { isBack: gone !== undefined && !gone.includes(userId) };
}

async function leave({ storage, user, firebase }: Session) {
  await clearLeaving(storage, user.id);
  await firebase.signOut();
}

// Where the browser keeps no lasting storage, there is no copy to delete, and storage refuses every call.
const keepsNothing = (storage: Storage) => storage.state().lasting === false;

/** Deletes this browser's copy of the account, with any edits not yet sent, then signs out of every tab. */
export async function signOut(session: Session) {
  if (!keepsNothing(session.storage)) await session.storage.removeAccount(session.user.id);
  await leave(session);
}

/** What stopped a sign-out: how many edits haven't reached the server, and what isn't saved. */
export type Held = { unsent: number; unsaved: Unsaved[] };

/**
 * Signs out only if nothing of the user's would be lost. Whether every edit has reached the server is decided in the
 * same transaction as the deletion. It returns what stopped it, or null once it has signed out.
 */
export async function signOutIfSent(session: Session): Promise<Held | null> {
  const { storage, user } = session;
  for (;;) {
    const unsaved = keepsNothing(storage) ? [] : await unsavedWork(storage, user.id);
    if (unsaved.length > 0) return { unsent: (await storage.read('syncStatus', user.id)).unsent, unsaved };
    if (keepsNothing(storage) || (await storage.removeAccount(user.id, { ifSent: true }))) {
      await leave(session);
      return null;
    }
    const { unsent } = await storage.read('syncStatus', user.id);
    if (unsent > 0) return { unsent, unsaved };
  }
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
 * signal stops waiting and leaves the account signed in. It returns what isn't saved by then, which stops it, or null
 * once it has signed out.
 */
export async function sendThenSignOut(session: Session, signal?: AbortSignal): Promise<Held | null> {
  const { storage, user } = session;
  storage.sync();
  for (;;) {
    await allSent(storage, user.id, signal);
    const unsaved = await unsavedWork(storage, user.id);
    signal?.throwIfAborted();
    if (unsaved.length > 0) return { unsent: 0, unsaved };
    if (await storage.removeAccount(user.id, { ifSent: true })) break;
  }
  await leave(session);
  return null;
}

/** Deletes the account on the server once sync has stopped, then signs out. */
export async function deleteAccount(session: Session) {
  const { storage, user, contentApiUrl } = session;
  // No tab syncs the account or takes its writes while the server deletes it.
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
  accountDeleted.mark();
  try {
    await signOut(session);
  } finally {
    await resume();
  }
}
