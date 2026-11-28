import { Navigate, Outlet, useLocation } from 'react-router';
import { useAuth } from './AuthProvider';

export type ReturnState = { from?: string };

export function RequireSignIn() {
  const { status } = useAuth();
  const location = useLocation();
  if (status === 'restoring') return null;
  if (status === 'signedOut') {
    const state: ReturnState = { from: location.pathname + location.search + location.hash };
    return <Navigate to="/login" replace state={state} />;
  }
  return <Outlet />;
}
