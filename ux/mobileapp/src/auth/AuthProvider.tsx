import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import * as api from './api';
import { authConfig } from './config';
import { appleCredential, googleIdToken } from './native';
import { clearSession, loadSession, pendingEmail, saveSession } from './session';

type Status = 'loading' | 'unreadable' | 'signedOut' | 'signedIn';

type Auth = {
  status: Status;
  user: api.User | null;
  readSessionAgain(): void;
  signInWithGoogle(): Promise<void>;
  signInWithApple(): Promise<void>;
  sendEmailLink(email: string): Promise<void>;
  completeEmailLink(oobCode: string, email?: string): Promise<'signedIn' | 'needsEmail'>;
  authorizedFetch(path: string, init?: RequestInit): Promise<Response>;
};

const AuthContext = createContext<Auth | null>(null);

const expired = (credentials: api.Credentials) => credentials.expiresAt - 60_000 <= Date.now();

export function AuthProvider({ children }: { children: ReactNode }) {
  const [read, setRead] = useState<'reading' | 'read' | 'failed'>('reading');
  const [session, setSession] = useState<api.Session | null>(null);
  const current = useRef<api.Session | null>(null);
  const refreshing = useRef<Promise<api.Session | null> | null>(null);
  // An email link works once, so its tokens are kept until the content API accepts them.
  const redeemed = useRef(new Map<string, api.Credentials>());

  const apply = useCallback((next: api.Session | null) => {
    current.current = next;
    setSession(next);
  }, []);

  const start = useCallback(
    async (next: api.Session) => {
      await saveSession(next);
      apply(next);
    },
    [apply],
  );

  // Only a rejected refresh token signs the user out; with no network the stored session stays.
  const refresh = useCallback(() => {
    refreshing.current ??= (async () => {
      const stale = current.current;
      if (!stale) return null;
      try {
        const next = await api.refresh(stale);
        await start(next);
        return next;
      } catch (error) {
        if (error instanceof api.HttpError && error.status === 401) {
          await clearSession();
          apply(null);
          return null;
        }
        return stale;
      }
    })().finally(() => {
      refreshing.current = null;
    });
    return refreshing.current;
  }, [start, apply]);

  const readSession = useCallback(() => {
    setRead('reading');
    loadSession().then(
      (stored) => {
        apply(stored);
        setRead('read');
        if (stored && expired(stored)) void refresh();
      },
      () => setRead('failed'),
    );
  }, [apply, refresh]);

  useEffect(readSession, [readSession]);

  const auth = useMemo<Auth>(
    () => ({
      status: read === 'reading' ? 'loading' : read === 'failed' ? 'unreadable' : session ? 'signedIn' : 'signedOut',
      readSessionAgain: readSession,
      user: session?.user ?? null,
      async signInWithGoogle() {
        const idToken = await googleIdToken();
        if (idToken) await start(await api.signInWithIdp('google.com', idToken));
      },
      async signInWithApple() {
        const credential = await appleCredential();
        if (credential)
          await start(
            await api.signInWithIdp('apple.com', credential.identityToken, credential.nonce, credential.authorizationCode),
          );
      },
      async sendEmailLink(email) {
        await api.sendEmailLink(email);
        await pendingEmail.set(email);
      },
      async completeEmailLink(oobCode, email) {
        let tokens = redeemed.current.get(oobCode);
        if (!tokens) {
          const address = email ?? (await pendingEmail.get());
          if (!address) return 'needsEmail';
          tokens = await api.redeemEmailLink(address, oobCode);
          redeemed.current.set(oobCode, tokens);
        }
        if (expired(tokens)) {
          tokens = await api.refresh(tokens);
          redeemed.current.set(oobCode, tokens);
        }
        await start(await api.authenticate(tokens));
        redeemed.current.delete(oobCode);
        await pendingEmail.clear();
        return 'signedIn';
      },
      async authorizedFetch(path, init = {}) {
        let active = current.current;
        if (active && expired(active)) active = await refresh();
        if (!active) throw new Error('Not signed in');
        const headers = new Headers(init.headers);
        headers.set('X-USER-AUTH', active.idToken);
        return fetch(`${authConfig.contentApiUrl}${path}`, { ...init, headers });
      },
    }),
    [read, session, readSession, start, refresh],
  );

  return <AuthContext.Provider value={auth}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('useAuth needs an AuthProvider');
  return auth;
}
