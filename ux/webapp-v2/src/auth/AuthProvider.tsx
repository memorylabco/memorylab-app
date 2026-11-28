import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { AuthServices, SignedInUser } from './services';

export type AuthStatus = 'restoring' | 'signedIn' | 'signedOut';

type Auth = { status: AuthStatus; user: SignedInUser | null; services: AuthServices };

const AuthContext = createContext<Auth | null>(null);

export function AuthProvider({ services, children }: { services: AuthServices; children: ReactNode }) {
  const [session, setSession] = useState<{ status: AuthStatus; user: SignedInUser | null }>({
    status: 'restoring',
    user: null,
  });

  useEffect(
    () => services.firebase.onUserChanged((user) => setSession({ status: user ? 'signedIn' : 'signedOut', user })),
    [services.firebase],
  );

  const auth = useMemo(() => ({ ...session, services }), [session, services]);
  return <AuthContext.Provider value={auth}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('useAuth needs an AuthProvider above it');
  return auth;
}
