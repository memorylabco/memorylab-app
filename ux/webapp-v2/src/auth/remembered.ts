// v1 uses the same keys, so a link or a Google return begun in v1 completes in v2.
const emailKey = 'emailForSignIn';
const nonceKey = 'oauthNonce';
const returnKey = 'memorylab-return-to';
const deletedKey = 'memorylab-account-deleted';

function read(storage: () => Storage, key: string) {
  try {
    return storage().getItem(key);
  } catch {
    return null;
  }
}

function write(storage: () => Storage, key: string, value: string | null) {
  try {
    if (value === null) storage().removeItem(key);
    else storage().setItem(key, value);
  } catch {
    // Without storage the flow still works in this tab, and asks for what it can't find later.
  }
}

const local = () => localStorage;
const session = () => sessionStorage;

export const pendingEmail = {
  get: () => read(local, emailKey),
  set: (email: string) => write(local, emailKey, email),
  clear: () => write(local, emailKey, null),
};

export function newNonce() {
  const nonce = crypto.randomUUID();
  write(session, nonceKey, nonce);
  return nonce;
}

export function takeNonce() {
  const nonce = read(session, nonceKey);
  write(session, nonceKey, null);
  return nonce;
}

const isAppPath = (path: unknown): path is string =>
  typeof path === 'string' && /^\/(?![/\\])/.test(path) && !path.startsWith('/login');

// Sign-in leaves the page for Google, Apple or the email, so the route asked for is kept across the trip.
// A retry from a fresh /login has no route of its own, so it keeps the one already saved.
export function rememberReturn(path: unknown) {
  if (isAppPath(path)) write(local, returnKey, path);
}

export function returnPath(path: unknown): string {
  if (isAppPath(path)) return path;
  const stored = read(local, returnKey);
  return isAppPath(stored) ? stored : '/';
}

export function forgetReturn() {
  write(local, returnKey, null);
}

/** Marks this tab's next sign-in page as following the account's deletion, which it says until it is forgotten. */
export const accountDeleted = {
  mark: () => write(session, deletedKey, 'true'),
  get: () => read(session, deletedKey) === 'true',
  forget: () => write(session, deletedKey, null),
};
