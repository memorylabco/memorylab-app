import { providerStartUrl, registerUser, type Provider } from './contentApi';
import { newNonce, takeNonce } from './remembered';
import type { AuthServices, FirebaseAuth } from './services';

// The content API appends its error to the return URL with a second "?", so both separators split parameters.
export function pageParams() {
  return new URLSearchParams(window.location.search.slice(1).replace(/\?/g, '&'));
}

// `returnPath` is where the content API sends the browser back to, on this origin.
export function startProvider(services: AuthServices, provider: Provider, returnPath: string) {
  const separator = returnPath.includes('?') ? '&' : '?';
  const returnUrl = `${window.location.origin}${returnPath}${separator}nonce=${newNonce()}`;
  services.leavePage(providerStartUrl(provider, returnUrl));
}

export type ProviderReturn = { token: string } | { failed: Provider | 'unasked' } | null;

// What a return from the content API's Google or Apple sign-in brought back, if this page load is one.
export function providerReturn(): ProviderReturn {
  const params = pageParams();
  const failed = (['google', 'apple'] as const).find((provider) => params.get(`${provider}Error`) === 'true');
  const token = new URLSearchParams(window.location.hash.slice(1)).get('customToken');
  if (!failed && !token) return null;
  const asked = takeNonce();
  if (failed) return { failed };
  return asked && params.get('nonce') === asked ? { token: token! } : { failed: 'unasked' };
}

export async function signInWithEmailLink(firebase: FirebaseAuth, email: string, link: string) {
  const user = await firebase.signInWithEmailLink(email, link);
  try {
    await registerUser(await user.idToken());
  } catch (error) {
    await firebase.signOut();
    throw error;
  }
  return user;
}

export const isUsedOrExpired = (code: string) =>
  code === 'auth/expired-action-code' || code === 'auth/invalid-action-code';
