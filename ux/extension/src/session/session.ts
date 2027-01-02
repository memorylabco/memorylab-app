type Session = { id: string; email: string | null; token: string; refreshToken: string; expiresAt: number };
type Issued = { token: string; refreshToken: string; expiresIn: number };

const refreshBeforeEndMs = 5 * 60_000;
const answerWithinMs = 30_000;

export class SignedOut extends Error {
  constructor() {
    super('Nobody is signed in to the extension');
  }
}

const read = async () => (await chrome.storage.local.get<{ session?: Session }>('session')).session;

// The panel and the worker share the stored session, and a reply can arrive after the other changed it.
const change = (next: (stored: Session | undefined) => Session | undefined) =>
  navigator.locks.request('session', async () => {
    const session = next(await read());
    await (session ? chrome.storage.local.set({ session }) : chrome.storage.local.remove('session'));
    return session;
  });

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

/** Starts a session of the extension's own from the ID token of the account the web app signed in. */
export async function startSession(webToken: string) {
  const response = await post('/authenticate/exchange-token', { firebaseToken: webToken });
  if (!response.ok) throw new Error(`The content API answered ${response.status} to a sign-in`);
  const issued: Issued & { user: { email: string | null } } = await response.json();
  await change(() => ({ id: crypto.randomUUID(), email: issued.user.email, ...tokens(issued) }));
}

/** Leaves the web app signed in: Firebase can end every session of an account, but not one of them. */
export async function signOut() {
  await change(() => undefined);
}

/** The account's ID token, for the content API. Throws SignedOut when nobody is signed in, or the session has ended. */
export async function idToken(forceRefresh = false): Promise<string> {
  const session = await read();
  if (!session) throw new SignedOut();
  if (!forceRefresh && Date.now() < session.expiresAt - refreshBeforeEndMs) return session.token;

  const response = await post('/authenticate/refresh', { refreshToken: session.refreshToken });
  if (response.status === 401) {
    await change((stored) => (stored?.refreshToken === session.refreshToken ? undefined : stored));
    throw new SignedOut();
  }
  if (!response.ok) throw new Error(`The content API answered ${response.status} to a refresh`);
  const refreshed = { ...session, ...tokens(await response.json()) };
  const kept = await change((stored) => (stored?.id === session.id ? refreshed : stored));
  if (kept?.id !== session.id) throw new SignedOut();
  return kept.token;
}

export type Account = { email: string | null };

/** Calls `listener` with who is signed in, or null, now and on every change. Returns how to stop. */
export function watchAccount(listener: (account: Account | null) => void) {
  const tell = (session: Session | undefined) => listener(session ? { email: session.email } : null);
  const changed = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'local' && changes.session) tell(changes.session.newValue as Session | undefined);
  };
  chrome.storage.onChanged.addListener(changed);
  void read().then(tell);
  return () => chrome.storage.onChanged.removeListener(changed);
}
