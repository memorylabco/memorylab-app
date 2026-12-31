const scriptIn = (page: Document) => page.querySelector('script[type="module"][src]')?.getAttribute('src');

const answerWithinMs = 10_000;

/** Whether the web app's address now serves a release other than this page's, or can't be reached. */
export async function releaseServed(): Promise<'same' | 'other' | 'unreachable'> {
  try {
    const response = await fetch(window.location.pathname, { cache: 'no-store', signal: AbortSignal.timeout(answerWithinMs) });
    if (!response.ok) return 'unreachable';
    const served = scriptIn(new DOMParser().parseFromString(await response.text(), 'text/html'));
    return served && served !== scriptIn(document) ? 'other' : 'same';
  } catch {
    return 'unreachable';
  }
}

const reloadedKey = 'memorylab-reloaded-at';
const againAfterMs = 60_000;

/** Reloads the page, unless it did so moments ago, as while a deployment is still reaching every server. */
export function reloadOnce(): boolean {
  try {
    if (Date.now() - Number(sessionStorage.getItem(reloadedKey)) < againAfterMs) return false;
    sessionStorage.setItem(reloadedKey, String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}
