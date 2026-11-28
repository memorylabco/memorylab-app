import { contentApiUrl } from './config';

export type Provider = 'google' | 'apple';

export const providerName: Record<Provider, string> = { google: 'Google', apple: 'Apple' };

async function post(path: string, body: unknown) {
  const response = await fetch(`${contentApiUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${path} answered ${response.status}`);
  return response;
}

// The content API signs in with Google or Apple and redirects to `returnUrl` with a Firebase custom token in the hash.
export const providerStartUrl = (provider: Provider, returnUrl: string) =>
  `${contentApiUrl}/${provider}/authenticate/start?state=${encodeURIComponent(returnUrl)}`;

export async function sendEmailLink(email: string, continueUrl: string) {
  await post('/authenticate/email-link', { email, continueUrl });
}

// Creates the content API's record of a user who signed in with an email link.
export async function registerUser(firebaseToken: string) {
  await post('/authenticate', { firebaseToken });
}
