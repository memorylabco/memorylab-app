import { fromKept, listRelease, openKept, pagePath } from './kept';

// The build writes this as /sw.js where the service worker is on, with every file of the release and its hash.
declare const RELEASE: Record<string, string>;

type Scope = {
  skipWaiting(): Promise<void>;
  addEventListener(type: 'install', listener: (event: { waitUntil(work: Promise<unknown>): void }) => void): void;
  addEventListener(type: 'fetch', listener: (event: { request: Request; respondWith(answer: Promise<Response>): void }) => void): void;
};
const scope = self as unknown as Scope;

const answerWithinMs = 5000;

async function fetchWhole(path: string) {
  const response = await fetch(path, { integrity: RELEASE[path], cache: 'no-cache' });
  // A browser refuses to open a page from a response that says it was redirected, and a new one doesn't.
  return new Response(response.body, response);
}

async function keepRelease() {
  const kept = await openKept();
  const files = Object.keys(RELEASE).filter((path) => path !== pagePath);
  await Promise.all(
    files.map(async (path) => {
      if (!(await kept.match(path))) await kept.put(path, await fetchWhole(path));
    }),
  );
  // Last, so a page is never kept without its files.
  await kept.put(pagePath, await fetchWhole(pagePath));
  await listRelease(kept, files);
}

const orNothing = <T>(answer: Promise<T>) => answer.catch(() => undefined);

async function answerPage(request: Request): Promise<Response> {
  const network = fetch(request);
  const late = new Promise<undefined>((resolve) => setTimeout(resolve, answerWithinMs));
  const answer = await Promise.race([orNothing(network), late]);
  if (answer && answer.status < 500) return answer;
  return (await orNothing(fromKept(pagePath))) ?? network;
}

const answerFile = async (request: Request) => (await orNothing(fromKept(request.url))) ?? fetch(request);

/** The extension's page, and a sign-in on its way back from Google, Apple or an email, which only the network may answer. */
const isSignInUnderWay = ({ pathname, search }: URL) => /^\/auth(\/|$)/i.test(pathname) || (/^\/login(\/|$)/i.test(pathname) && search !== '');

scope.addEventListener('install', (event) => event.waitUntil(keepRelease().then(() => scope.skipWaiting())));

scope.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  if (request.mode === 'navigate') {
    if (!isSignInUnderWay(url)) event.respondWith(answerPage(request));
  } else if (url.pathname.startsWith('/assets/')) event.respondWith(answerFile(request));
});
