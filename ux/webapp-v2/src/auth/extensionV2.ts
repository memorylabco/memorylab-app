type Runtime = { sendMessage(extensionId: string, message: object): Promise<{ signedIn: boolean } | undefined> };

// Chrome gives this to a page only where an installed extension lists the page's address in its manifest.
const runtime = () => (globalThis as { chrome?: { runtime?: Runtime } }).chrome?.runtime;

export const extensionIsHere = () => runtime()?.sendMessage !== undefined;

/** Hands extension v2, and no other, the ID token for the sign-in it asked for with `state`. Resolves to whether it signed in. */
export async function signInExtension(state: string, token: string): Promise<boolean> {
  const answer = await runtime()?.sendMessage(import.meta.env.VITE_EXTENSION_ID, { type: 'SIGN_IN', state, token });
  return answer?.signedIn === true;
}
