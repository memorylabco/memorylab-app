/** `id` is this sign-in's, and `userId` the account's. */
export type Session = { id: string; userId: string; email: string | null; token: string; refreshToken: string; expiresAt: number };
export type SignInRequest = { state: string; until: number; answered: boolean };
export type Stored = { session?: Session; signInRequest?: SignInRequest };

export const read = () => chrome.storage.local.get<Stored>(['session', 'signInRequest']);

/** Changes what is stored in one step, as the panel and the worker share it, and a reply can come after the other changed it. */
export const change = (next: (stored: Stored) => Stored) =>
  navigator.locks.request('session', async () => {
    const { session, signInRequest } = next(await read());
    await chrome.storage.local.set({ ...(session && { session }), ...(signInRequest && { signInRequest }) });
    await chrome.storage.local.remove([...(session ? [] : ['session']), ...(signInRequest ? [] : ['signInRequest'])]);
    return { session, signInRequest };
  });
