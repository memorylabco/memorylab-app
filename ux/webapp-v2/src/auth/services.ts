export type SignedInUser = {
  id: string;
  email: string | null;
  idToken(forceRefresh?: boolean): Promise<string>;
};

// Firebase Auth, as v2 uses it. Errors carry Firebase's `code`, such as 'auth/expired-action-code'.
export type FirebaseAuth = {
  // Called once Firebase has restored or ruled out a session, then on every change.
  onUserChanged(listener: (user: SignedInUser | null) => void): () => void;
  signInWithCustomToken(token: string): Promise<SignedInUser>;
  isEmailLink(url: string): boolean;
  signInWithEmailLink(email: string, url: string): Promise<SignedInUser>;
  signOut(): Promise<void>;
};

export type ExtensionMessage = { type: 'AUTH_SUCCESS'; token: string } | { type: 'AUTH_ERROR'; error: string };

export type AuthServices = {
  firebase: FirebaseAuth;
  // An Auth instance whose sign-ins last only for the page, and never touch the web app's session.
  extensionFirebase(): FirebaseAuth;
  leavePage(url: string): void;
  // Leaves the page without keeping it in the tab's history.
  replacePage(url: string): void;
  closeTab(): void;
  sendToExtension(message: ExtensionMessage): void;
};

export function errorCode(error: unknown): string {
  return typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
}
