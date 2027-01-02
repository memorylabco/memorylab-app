type Answer = { waiting?: boolean; signedIn?: boolean };
type Runtime = { sendMessage(extensionId: string, message: object): Promise<Answer | undefined> };

// Chrome gives this to a page only where an installed extension lists the page's address in its manifest.
const runtime = () => (globalThis as { chrome?: { runtime?: Runtime } }).chrome?.runtime;

const send = async (message: object) => runtime()?.sendMessage(import.meta.env.VITE_EXTENSION_ID, message);

/** Whether extension v2 is in this browser and waits for the sign-in it asked for with `state`. */
export async function extensionIsWaiting(state: string): Promise<boolean> {
  try {
    return (await send({ type: 'IS_WAITING', state }))?.waiting === true;
  } catch {
    return false;
  }
}

/** Hands extension v2, and no other, the ID token for the sign-in it asked for with `state`. Resolves to whether it signed in. */
export async function signInExtension(state: string, token: string): Promise<boolean> {
  return (await send({ type: 'SIGN_IN', state, token }))?.signedIn === true;
}
