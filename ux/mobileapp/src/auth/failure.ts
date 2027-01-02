import { ConnectionError, HttpError } from './api';

export type SignInFailure = 'connection' | 'refused';

export const failureMessages: Record<SignInFailure, string> = {
  connection: "We couldn't sign you in. Check your connection and try again.",
  refused: "We couldn't sign you in. Try again, or choose another way to sign in.",
};

// Only Google Sign-In on Android reports a network failure, as Google Play services' NETWORK_ERROR.
const googleNetworkError = '7';

export function signInFailure(error: unknown): SignInFailure {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown };
  // An HttpError's message already carries its code.
  console.warn(`Sign-in failed${code === undefined || error instanceof HttpError ? '' : ` (${code})`}: ${String(message ?? error)}`);
  return error instanceof ConnectionError || code === googleNetworkError ? 'connection' : 'refused';
}

export type PasswordFailure = SignInFailure | 'wrongPassword' | 'tooManyTries';

export const passwordFailureMessages: Record<PasswordFailure, string> = {
  ...failureMessages,
  wrongPassword: "That password doesn't match this account. Check it and try again.",
  tooManyTries: 'Too many tries. Wait a few minutes, then try again.',
};

const wrongPasswordCodes = ['INVALID_LOGIN_CREDENTIALS', 'INVALID_PASSWORD', 'EMAIL_NOT_FOUND'];

export function passwordFailure(error: unknown): PasswordFailure {
  const failed = signInFailure(error);
  const code = error instanceof HttpError ? (error.code ?? '') : '';
  if (wrongPasswordCodes.includes(code)) return 'wrongPassword';
  // Firebase puts an explanation after this code.
  return code.startsWith('TOO_MANY_ATTEMPTS_TRY_LATER') ? 'tooManyTries' : failed;
}
