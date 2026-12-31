// The accounts this page knows have left the browser, by signing out or being deleted.
const left = new Set<string>();

/** Whether the account has left the browser, after which nothing it writes may be kept here. */
export const hasLeft = (userId: string) => left.has(userId);

export const markLeft = (userId: string) => void left.add(userId);

export const markBack = (userId: string) => void left.delete(userId);

export const accountsLeft = () => [...left];
