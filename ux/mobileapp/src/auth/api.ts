import { authConfig } from './config';

export type User = { id: string; email: string | null; name: string; picture: string; aiCredit: number };

export type Credentials = { idToken: string; refreshToken: string; expiresAt: number };

export type Session = Credentials & { user: User };

type FirebaseTokens = { idToken: string; refreshToken: string; expiresIn: string | number };

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
  ) {
    super(`Request failed with ${status}${code ? `: ${code}` : ''}`);
  }
}

export class ConnectionError extends Error {}

async function post(url: string, body: unknown) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch((error: unknown) => {
    throw new ConnectionError(`No answer from ${new URL(url).host}: ${error instanceof Error ? error.message : String(error)}`);
  });
  if (!response.ok) {
    const error = await response.json().catch(() => undefined);
    throw new HttpError(response.status, error?.error?.message ?? error?.error);
  }
  return response;
}

const firebase = (method: string) =>
  `${authConfig.firebaseAuthUrl}/accounts:${method}?key=${encodeURIComponent(authConfig.firebaseApiKey)}`;

const credentials = ({ idToken, refreshToken, expiresIn }: FirebaseTokens): Credentials => ({
  idToken,
  refreshToken,
  expiresAt: Date.now() + Number(expiresIn) * 1000,
});

export async function authenticate(signedIn: Credentials, appleAuthorizationCode?: string | null): Promise<Session> {
  const response = await post(`${authConfig.contentApiUrl}/authenticate`, {
    firebaseToken: signedIn.idToken,
    ...(appleAuthorizationCode ? { appleAuthorizationCode } : {}),
  });
  const { user } = await response.json();
  return { ...signedIn, user };
}

export async function signInWithIdp(
  providerId: 'google.com' | 'apple.com',
  idToken: string,
  nonce?: string,
  appleAuthorizationCode?: string | null,
) {
  const postBody = new URLSearchParams({ id_token: idToken, providerId, ...(nonce ? { nonce } : {}) });
  const response = await post(firebase('signInWithIdp'), {
    postBody: postBody.toString(),
    requestUri: 'http://localhost',
    returnSecureToken: true,
  });
  return authenticate(credentials(await response.json()), appleAuthorizationCode);
}

export async function redeemEmailLink(email: string, oobCode: string) {
  const response = await post(firebase('signInWithEmailLink'), { email, oobCode });
  return credentials(await response.json());
}

export async function signInWithPassword(email: string, password: string) {
  const response = await post(firebase('signInWithPassword'), { email, password, returnSecureToken: true });
  return authenticate(credentials(await response.json()));
}

export async function sendEmailLink(email: string) {
  await post(`${authConfig.contentApiUrl}/authenticate/email-link`, { email, continueUrl: authConfig.emailLinkUrl });
}

export async function refresh<T extends Credentials>(stale: T): Promise<T> {
  const response = await post(`${authConfig.contentApiUrl}/authenticate/refresh`, { refreshToken: stale.refreshToken });
  const { token, refreshToken, expiresIn } = await response.json();
  return { ...stale, ...credentials({ idToken: token, refreshToken, expiresIn }) };
}
