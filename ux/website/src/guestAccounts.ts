const setting = import.meta.env.PUBLIC_GUEST_ACCOUNTS;
if (import.meta.env.PROD && setting !== 'on' && setting !== 'off') {
  throw new Error(`PUBLIC_GUEST_ACCOUNTS must be on or off, not ${setting}`);
}

export const hasGuestAccounts = setting === 'on';
export const START_FREE = hasGuestAccounts ? 'Start for free — no account needed.' : 'Start for free.';
