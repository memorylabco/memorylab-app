import { startSession } from './session';
import { change, read, type SignInRequest } from './store';

const answerWithinMs = 60 * 60_000;
const closeAfterMs = 2000;
const page = () => `${import.meta.env.VITE_WEB_APP_URL}/auth`;

const isOpen = (request: SignInRequest | undefined) => !!request && !request.answered && Date.now() < request.until;

/**
 * Opens the web app's sign-in page in a new tab. Someone signed in to the web app is signed in as that account at once,
 * unless they want `another`.
 */
export async function askToSignIn({ another = false } = {}) {
  // On disk, as an emailed link can be opened after Chrome restarts.
  const { signInRequest } = await change((stored) => ({
    ...stored,
    signInRequest: {
      // A tab opened earlier can still answer.
      state: isOpen(stored.signInRequest) ? stored.signInRequest!.state : crypto.randomUUID(),
      until: Date.now() + answerWithinMs,
      answered: false,
    },
  }));
  // Chrome goes back to the opener when the sign-in's tab closes.
  const [reading] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = `${page()}?extensionAuth=true&state=${signInRequest!.state}${another ? '&account=another' : ''}`;
  const { id: signInTab } = await chrome.tabs.create({ url, openerTabId: reading?.id });
  await chrome.storage.session.set({ signInTab });
}

async function isWaiting(state: unknown) {
  const { signInRequest } = await read();
  return isOpen(signInRequest) && signInRequest!.state === state;
}

// Each request takes one answer.
async function take(state: unknown) {
  let taken = false;
  await change((stored) => {
    taken = isOpen(stored.signInRequest) && stored.signInRequest!.state === state;
    return taken ? { ...stored, signInRequest: { ...stored.signInRequest!, answered: true } } : stored;
  });
  return taken;
}

// Without the state, a link to a sign-in of someone else's would put this person's notes in their account.
async function accept(state: unknown, token: unknown): Promise<boolean> {
  if (typeof state !== 'string' || typeof token !== 'string' || !(await take(state))) return false;
  try {
    return await startSession(state, token);
  } catch {
    return false;
  }
}

async function answer(message: unknown) {
  const { type, state, token } = (message ?? {}) as Record<string, unknown>;
  // An emailed link works once, so the page asks before it uses one.
  if (type === 'IS_WAITING') return { waiting: await isWaiting(state) };
  return { signedIn: type === 'SIGN_IN' && (await accept(state, token)) };
}

// Chrome lets no page close a tab that has been elsewhere, as to Google and back. An emailed link's tab can be the mail's.
async function closeSignInTab(tab: number) {
  const { signInTab } = await chrome.storage.session.get<{ signInTab?: number }>('signInTab');
  if (tab === signInTab) await chrome.tabs.remove(tab).catch(() => {});
}

// Returns a check, made once, of whether the tab still shows the page it does now.
function watchPage(tab: number) {
  let left = false;
  const updated = (id: number, { status }: { status?: string }) => {
    if (id === tab && status === 'loading') left = true;
  };
  chrome.tabs.onUpdated.addListener(updated);
  return () => {
    chrome.tabs.onUpdated.removeListener(updated);
    return !left;
  };
}

const isSignInPage = ({ url }: chrome.runtime.MessageSender) => {
  if (!url) return false;
  const { origin, pathname } = new URL(url);
  return origin + pathname === page();
};

/** Tells the sign-in page whether its sign-in is waited for, then signs in with what it sends. */
export function answerSignInPage() {
  chrome.runtime.onMessageExternal.addListener((message, sender, respond) => {
    if (!isSignInPage(sender)) return;
    const tab = sender.tab?.id;
    const stillThere = tab === undefined ? () => false : watchPage(tab);
    void answer(message).then((reply) => {
      respond(reply);
      setTimeout(() => {
        if (stillThere() && reply.signedIn) void closeSignInTab(tab!);
      }, closeAfterMs);
    });
    return true;
  });
}
