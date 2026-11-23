import { saveSession } from '../auth/session';
import { user } from './fakes';

export function signedIn() {
  return saveSession({ user, idToken: 'stored-id-token', refreshToken: 'stored-refresh-token', expiresAt: Date.now() + 60 * 60 * 1000 });
}
