import { initializeApp } from 'firebase/app';
import {
  getAuth,
  inMemoryPersistence,
  initializeAuth,
  isSignInWithEmailLink,
  onAuthStateChanged,
  signInWithCustomToken,
  signInWithEmailLink,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import { firebaseConfig } from './config';
import { extensionMessenger } from './extensionMessenger';
import type { AuthServices, FirebaseAuth, SignedInUser } from './services';

// The only module that talks to Firebase.
function wrap(auth: Auth): FirebaseAuth {
  // v1's guest mode signed in anonymously; v2 has no guests.
  const signedIn = (user: User | null): SignedInUser | null =>
    user && !user.isAnonymous
      ? { id: user.uid, email: user.email, idToken: (forceRefresh) => user.getIdToken(forceRefresh) }
      : null;
  const required = (user: User) => {
    const result = signedIn(user);
    if (!result) throw new Error('Firebase signed in a guest');
    return result;
  };

  return {
    onUserChanged: (listener) => onAuthStateChanged(auth, (user) => listener(signedIn(user))),
    signInWithCustomToken: async (token) => required((await signInWithCustomToken(auth, token)).user),
    isEmailLink: (url) => isSignInWithEmailLink(auth, url),
    signInWithEmailLink: async (email, url) => required((await signInWithEmailLink(auth, email, url)).user),
    signOut: () => signOut(auth),
  };
}

export function browserAuthServices(): AuthServices {
  let extension: FirebaseAuth | undefined;
  return {
    firebase: wrap(getAuth(initializeApp(firebaseConfig))),
    extensionFirebase: () =>
      (extension ??= wrap(initializeAuth(initializeApp(firebaseConfig, 'extension'), { persistence: inMemoryPersistence }))),
    leavePage: (url) => window.location.assign(url),
    replacePage: (url) => window.location.replace(url),
    closeTab: () => window.close(),
    sendToExtension: extensionMessenger(window),
  };
}
