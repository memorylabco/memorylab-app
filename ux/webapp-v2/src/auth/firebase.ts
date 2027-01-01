import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  indexedDBLocalPersistence,
  inMemoryPersistence,
  initializeAuth,
  isSignInWithEmailLink,
  onAuthStateChanged,
  reload,
  signInWithCustomToken,
  signInWithEmailLink,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import { firebaseConfig } from './config';
import { extensionMessenger } from './extensionMessenger';
import { errorCode, type AuthServices, type FirebaseAuth, type SignedInUser } from './services';

const startUpMs = 2000;
const answerMs = 30_000;
const askAgainMs = 10_000;
const toFirebase = /\/(identitytoolkit|securetoken)\.googleapis\.com\//;

/**
 * Gives Firebase's requests `startUpMs` in all until it has restored the session, and resolves then. It otherwise waits
 * half a minute for its server before it says who is signed in. Without an answer it goes by the account this browser
 * keeps, which is checked as soon as the network answers.
 */
function limitStartUp(auth: Auth): Promise<void> {
  const fetchUnlimited = window.fetch;
  let limit: AbortSignal | undefined;
  let unanswered = false;
  window.fetch = async (input, init) => {
    if (!toFirebase.test(String(input))) return fetchUnlimited(input, init);
    limit ??= AbortSignal.timeout(startUpMs);
    try {
      const answer = await fetchUnlimited(input, { ...init, signal: limit });
      // An answer can also stall part-way, which Firebase has no limit for.
      await answer.clone().json();
      return answer;
    } catch (error) {
      unanswered = true;
      throw error;
    }
  };
  return auth.authStateReady().then(() => {
    window.fetch = fetchUnlimited;
    if (unanswered && auth.currentUser) void checkAccount(auth, auth.currentUser);
  });
}

const after = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Asks Firebase about the account until it answers. Firebase signs out one that is gone, disabled or signed out. */
async function checkAccount(auth: Auth, user: User) {
  while (auth.currentUser === user) {
    const answered = reload(user).then(
      () => true,
      (error: unknown) => errorCode(error) !== 'auth/network-request-failed',
    );
    // Firebase would wait for good for an answer that stalls part-way.
    if (await Promise.race([answered, after(answerMs).then(() => false)])) return;
    await after(askAgainMs);
  }
}

// The only module that talks to Firebase. A sign-in waits for `ready`, or its requests would share the start-up's limit.
function wrap(auth: Auth, ready: Promise<void>): FirebaseAuth {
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
    signInWithCustomToken: async (token) => {
      await ready;
      return required((await signInWithCustomToken(auth, token)).user);
    },
    isEmailLink: (url) => isSignInWithEmailLink(auth, url),
    signInWithEmailLink: async (email, url) => {
      await ready;
      return required((await signInWithEmailLink(auth, email, url)).user);
    },
    signOut: () => signOut(auth),
  };
}

export function browserAuthServices(): AuthServices {
  // Not getAuth(), which also readies a sign-in popup v2 never opens, and in Safari waits for Google's script first.
  const auth = initializeAuth(initializeApp(firebaseConfig), {
    persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence],
  });
  const ready = limitStartUp(auth);
  let extension: FirebaseAuth | undefined;
  return {
    firebase: wrap(auth, ready),
    extensionFirebase: () =>
      (extension ??= wrap(initializeAuth(initializeApp(firebaseConfig, 'extension'), { persistence: inMemoryPersistence }), ready)),
    leavePage: (url) => window.location.assign(url),
    replacePage: (url) => window.location.replace(url),
    closeTab: () => window.close(),
    sendToExtension: extensionMessenger(window),
  };
}
