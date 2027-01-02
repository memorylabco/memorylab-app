import { change, read, type Session } from './store';

type Issued = { token: string; refreshToken: string; expiresIn: number };

const refreshBeforeEndMs = 5 * 60_000;
const answerWithinMs = 30_000;

export class SignedOut extends Error {
  constructor() {
    super('Nobody is signed in to the extension');
  }
}

const post = (path: string, body: object) =>
  fetch(`${import.meta.env.VITE_CONTENT_API_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(answerWithinMs),
  });

const tokens = ({ token, refreshToken, expiresIn }: Issued) => ({
  token,
  refreshToken,
  expiresAt: Date.now() + expiresIn * 1000,
});

/**
 * Answers the request `state` with a session of the extension's own, from the ID token of the account the web app signed
 * in. Resolves to whether it did: by then the person can have asked again, or signed out.
 */
export async function startSession(state: string, webToken: string) {
  const response = await post('/authenticate/exchange-token', { firebaseToken: webToken });
  if (!response.ok) throw new Error(`The content API answered ${response.status} to a sign-in`);
  const issued: Issued & { user: { email: string | null } } = await response.json();
  const session = { id: crypto.randomUUID(), email: issued.user.email, ...tokens(issued) };
  const after = await change((stored) => (stored.signInRequest?.state === state ? { session } : stored));
  return after.session?.id === session.id;
}

/**
 * Also ends a request for a sign-in that is still open. Leaves the web app signed in: Firebase can end every session of
 * an account, but not one of them.
 */
export async function signOut() {
  await change(() => ({}));
}

/** Names the account a session is for, the same after signing in again. */
const keyOf = ({ id, email }: Session) => email ?? id;

/**
 * The account's ID token, for the content API. Throws SignedOut when nobody is signed in, or the session has ended, or
 * someone other than `account` is signed in now.
 */
export async function idToken(forceRefresh = false, account?: string): Promise<string> {
  const { session } = await read();
  if (!session || (account !== undefined && keyOf(session) !== account)) throw new SignedOut();
  if (!forceRefresh && Date.now() < session.expiresAt - refreshBeforeEndMs) return session.token;

  const response = await post('/authenticate/refresh', { refreshToken: session.refreshToken });
  if (response.status === 401) {
    await change((stored) => (stored.session?.refreshToken === session.refreshToken ? { ...stored, session: undefined } : stored));
    throw new SignedOut();
  }
  if (!response.ok) throw new Error(`The content API answered ${response.status} to a refresh`);
  const refreshed = { ...session, ...tokens(await response.json()) };
  const { session: kept } = await change((stored) => (stored.session?.id === session.id ? { ...stored, session: refreshed } : stored));
  if (kept?.id !== session.id) throw new SignedOut();
  return kept.token;
}

export type Account = { key: string; email: string | null };

/** The key of the account signed in now, if any. */
export async function currentAccount(): Promise<string | undefined> {
  const { session } = await read();
  return session && keyOf(session);
}

/** Calls `listener` with who is signed in, or null, now and on every change. Returns how to stop. */
export function watchAccount(listener: (account: Account | null) => void) {
  const tell = (session: Session | undefined) => listener(session ? { key: keyOf(session), email: session.email } : null);
  const changed = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'local' && changes.session) tell(changes.session.newValue as Session | undefined);
  };
  chrome.storage.onChanged.addListener(changed);
  void read().then(({ session }) => tell(session));
  return () => chrome.storage.onChanged.removeListener(changed);
}
