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
  /** `maySend` is asked before each send, as a request can wait for the sign-in to refresh. */
  authorizedFetch(path: string, init?: RequestInit, maySend?: () => boolean): Promise<Response>;
  // With a userId, signs out only if that user is still the one signed in.
  signOut(userId?: string): Promise<void>;
};

const AuthContext = createContext<Auth | null>(null);

const expired = (credentials: api.Credentials) => credentials.expiresAt - 60_000 <= Date.now();

export function AuthProvider({ children }: { children: ReactNode }) {
  const [read, setRead] = useState<'reading' | 'read' | 'failed'>('reading');
  const [session, setSession] = useState<api.Session | null>(null);
  const current = useRef<api.Session | null>(null);
  // Each sign-in and sign-out starts a new generation; work begun in an older one is dropped.
  const generation = useRef(0);
  const refreshing = useRef<{ generation: number; session: Promise<api.Session | null> } | null>(null);
  // Secure-store writes run in order, so a sign-out's clear lands after any save it raced.
  const writes = useRef<Promise<unknown>>(Promise.resolve());
  // An email link works once, so its tokens are kept until the content API accepts them.
  const redeemed = useRef(new Map<string, api.Credentials>());

  const apply = useCallback((next: api.Session | null) => {
    current.current = next;
    setSession(next);
  }, []);

  const persist = useCallback((write: () => Promise<void>) => {
    const done = writes.current.then(write, write);
    writes.current = done.catch(() => {});
    return done;
  }, []);

  const start = useCallback(
    async (next: api.Session) => {
      const started = ++generation.current;
      await persist(() => saveSession(next));
      if (generation.current === started) apply(next);
    },
    [persist, apply],
  );

  // The session stays on screen until its tokens are gone, so a failed clear can be retried.
  const end = useCallback(async () => {
    const ended = ++generation.current;
    await persist(clearSession);
    if (generation.current === ended) apply(null);
  }, [persist, apply]);

  // Only a rejected refresh token signs the user out; with no network the stored session stays.
  const refresh = useCallback(() => {
    if (refreshing.current?.generation === generation.current) return refreshing.current.session;
    const started = generation.current;
    const ongoing = {
      generation: started,
      session: (async () => {
        const stale = current.current;
        if (!stale) return null;
        try {
          const next = await api.refresh(stale);
          if (generation.current !== started) return null;
          await persist(() => saveSession(next));
          if (generation.current !== started) return null;
          apply(next);
          return next;
        } catch (error) {
          if (generation.current !== started) return null;
          if (error instanceof api.HttpError && error.status === 401) {
            await end();
            return null;
          }
          return stale;
        }
      })().finally(() => {
        if (refreshing.current === ongoing) refreshing.current = null;
      }),
    };
    refreshing.current = ongoing;
    return ongoing.session;
  }, [persist, apply, end]);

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
      async authorizedFetch(path, init = {}, maySend = () => true) {
        const send = (active: api.Session) => {
          if (!maySend()) throw new Error('This request may no longer be sent');
          const headers = new Headers(init.headers);
          headers.set('X-USER-AUTH', active.idToken);
          return fetch(`${authConfig.contentApiUrl}${path}`, { ...init, headers });
        };
        const started = generation.current;
        let active = current.current;
        if (active && expired(active)) active = await refresh();
        if (!active) throw new Error('Not signed in');
        const response = await send(active);
        // An ID token can be revoked or expire before the phone's clock says so.
        if (response.status !== 401 || generation.current !== started) return response;
        const refreshed = await refresh();
        return refreshed && refreshed.idToken !== active.idToken ? send(refreshed) : response;
      },
      async signOut(userId) {
        if (userId === undefined || current.current?.user.id === userId) await end();
      },
    }),
    [read, session, readSession, start, refresh, end],
  );

  return <AuthContext.Provider value={auth}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('useAuth needs an AuthProvider');
  return auth;
}
