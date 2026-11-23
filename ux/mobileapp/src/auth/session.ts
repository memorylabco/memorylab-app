import * as SecureStore from 'expo-secure-store';

import type { Session } from './api';

// Each token gets its own key: the Keychain and Keystore warn on values over 2 KB.
const keys = {
  idToken: 'auth.idToken',
  refreshToken: 'auth.refreshToken',
  profile: 'auth.profile',
  pendingEmail: 'auth.pendingEmail',
};

export async function loadSession(): Promise<Session | null> {
  const [idToken, refreshToken, profile] = await Promise.all([
    SecureStore.getItemAsync(keys.idToken),
    SecureStore.getItemAsync(keys.refreshToken),
    SecureStore.getItemAsync(keys.profile),
  ]);
  if (!idToken || !refreshToken || !profile) return null;
  const { user, expiresAt } = JSON.parse(profile);
  return { user, expiresAt, idToken, refreshToken };
}

export async function saveSession({ user, expiresAt, idToken, refreshToken }: Session) {
  await Promise.all([
    SecureStore.setItemAsync(keys.idToken, idToken),
    SecureStore.setItemAsync(keys.refreshToken, refreshToken),
    SecureStore.setItemAsync(keys.profile, JSON.stringify({ user, expiresAt })),
  ]);
}

export async function clearSession() {
  await Promise.all([
    SecureStore.deleteItemAsync(keys.idToken),
    SecureStore.deleteItemAsync(keys.refreshToken),
    SecureStore.deleteItemAsync(keys.profile),
  ]);
}

export const pendingEmail = {
  get: () => SecureStore.getItemAsync(keys.pendingEmail),
  set: (email: string) => SecureStore.setItemAsync(keys.pendingEmail, email),
  clear: () => SecureStore.deleteItemAsync(keys.pendingEmail),
};
