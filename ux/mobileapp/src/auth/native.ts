import { GoogleSignin } from '@react-native-google-signin/google-signin';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';

import { authConfig } from './config';

export async function googleIdToken(): Promise<string | null> {
  GoogleSignin.configure({ webClientId: authConfig.googleWebClientId, iosClientId: authConfig.googleIosClientId });
  await GoogleSignin.hasPlayServices();
  const result = await GoogleSignin.signIn();
  if (result.type !== 'success') return null;
  if (!result.data.idToken) throw new Error('Google returned no ID token');
  return result.data.idToken;
}

export const appleAvailable = () => AppleAuthentication.isAvailableAsync();

export type AppleCredential = { identityToken: string; nonce: string; authorizationCode: string | null };

export async function appleCredential(): Promise<AppleCredential | null> {
  // Apple signs the nonce's hash into the token; Firebase checks it against the raw nonce.
  const nonce = Crypto.randomUUID();
  const hashedNonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonce);
  try {
    const credential = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
      nonce: hashedNonce,
    });
    if (!credential.identityToken) throw new Error('Apple returned no identity token');
    return { identityToken: credential.identityToken, nonce, authorizationCode: credential.authorizationCode };
  } catch (error) {
    if ((error as { code?: string }).code === 'ERR_REQUEST_CANCELED') return null;
    throw error;
  }
}
