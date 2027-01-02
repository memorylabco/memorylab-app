import { startSession } from './session';

type Request = { state: string; until: number };

const answerWithinMs = 60 * 60_000;
const page = () => `${import.meta.env.VITE_WEB_APP_URL}/auth`;

const read = async () => {
  const { signInRequest } = await chrome.storage.local.get<{ signInRequest?: Request }>('signInRequest');
  return signInRequest && Date.now() < signInRequest.until ? signInRequest : undefined;
};

/** Opens the web app's sign-in page in a new tab. */
export async function askToSignIn() {
  // On disk, as an emailed link can be opened after Chrome restarts.
  const state = await navigator.locks.request('signInRequest', async () => {
    const state = (await read())?.state ?? crypto.randomUUID();
    await chrome.storage.local.set({ signInRequest: { state, until: Date.now() + answerWithinMs } });
    return state;
  });
  await chrome.tabs.create({ url: `${page()}?extensionAuth=true&state=${state}` });
}

// Each request takes one answer.
const take = (state: unknown) =>
  navigator.locks.request('signInRequest', async () => {
    const request = await read();
    if (!request || request.state !== state) return false;
    await chrome.storage.local.remove('signInRequest');
    return true;
  });

// Without the state, a link to a sign-in of someone else's would put this person's notes in their account.
async function accept(message: unknown): Promise<boolean> {
  const { type, state, token } = (message ?? {}) as Record<string, unknown>;
  if (type !== 'SIGN_IN' || typeof token !== 'string' || !(await take(state))) return false;
  try {
    await startSession(token);
    return true;
  } catch {
    return false;
  }
}

const isSignInPage = ({ url }: chrome.runtime.MessageSender) => {
  if (!url) return false;
  const { origin, pathname } = new URL(url);
  return origin + pathname === page();
};

/** Signs in with what the sign-in page sends, and tells it whether that worked. */
export function answerSignInPage() {
  chrome.runtime.onMessageExternal.addListener((message, sender, respond) => {
    if (!isSignInPage(sender)) return;
    void accept(message).then((signedIn) => respond({ signedIn }));
    return true;
  });
}
