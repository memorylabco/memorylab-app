/** What the service worker keeps of v2 for opening it offline, and the list of whose files they are. */
const cacheName = 'memorylab-kept';
export const pagePath = '/index.html';
const releasesPath = '/kept-releases';

/** How many releases before the newest keep their files, for the tabs still open on them. */
const releasesBefore = 2;

/** The files of each release kept, oldest first. The page kept is the last one's. */
type Releases = string[][];

export const openKept = () => caches.open(cacheName);

export const fromKept = (path: string) => caches.match(path, { cacheName, ignoreVary: true });

const releasesIn = async (kept: Cache): Promise<Releases> => (await (await kept.match(releasesPath))?.json()) ?? [];

/** Lists the release whose files and page have just been kept, and deletes the files only older ones had. */
export async function listRelease(kept: Cache, files: string[]) {
  const before = (await releasesIn(kept)).filter((release) => String(release) !== String(files));
  const releases = [...before, files].slice(-1 - releasesBefore);
  await kept.put(releasesPath, new Response(JSON.stringify(releases)));
  const wanted = new Set([pagePath, releasesPath, ...releases.flat()]);
  for (const request of await kept.keys()) if (!wanted.has(new URL(request.url).pathname)) await kept.delete(request);
}

/** Deletes the kept page unless it is from a release with this storage worker, as one before it can't open the database this one is about to change. */
export async function forgetPageBefore(storageWorker: string) {
  if (!(await caches.has(cacheName))) return;
  const kept = await openKept();
  if (!(await releasesIn(kept)).at(-1)?.includes(storageWorker)) await kept.delete(pagePath);
}

export const forgetKept = () => caches.delete(cacheName);
