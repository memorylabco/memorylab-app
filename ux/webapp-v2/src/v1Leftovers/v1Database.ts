import type { ContentDocument } from '@memorylab/core';

// v1 kept its content in RxDB's Dexie storage, which gives each collection an IndexedDB database of its own, named
// `rxdb-dexie-<database>--<schema version>--<collection>`.
const prefix = 'rxdb-dexie-memorylab--';
const contentDatabase = `${prefix}0--content`;

// Read as v1 read it: JSON where it parses, else the string. localStorage throws where site data is blocked.
function v1State(key: string): unknown {
  let value: string | null;
  try {
    value = localStorage.getItem(key);
  } catch {
    return undefined;
  }
  if (value === null) return undefined;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

/** What v1 kept of who was signed in to it. Its web app kept it in localStorage, and its extension in the extension's own. */
export type V1Session = { user?: unknown; isAnonymous?: unknown; anonymousUserId?: unknown };

const webSession = (): V1Session => ({
  user: v1State('user'),
  isAnonymous: v1State('isAnonymous'),
  anonymousUserId: v1State('anonymousUserId'),
});

/** The guests v1's session names: the guest signed in, or the one whose notes waited to be moved to an account. */
function guestsOf({ user, isAnonymous, anonymousUserId: waiting }: V1Session): Set<unknown> {
  const guests = new Set<unknown>();
  const id = (user as { id?: unknown } | undefined)?.id;
  if (isAnonymous === true && typeof id === 'string') guests.add(id);
  if (typeof waiting === 'string') guests.add(waiting);
  return guests;
}

async function v1Databases(): Promise<string[]> {
  if (typeof indexedDB === 'undefined') return [];
  const all = await indexedDB.databases();
  return all.flatMap(({ name }) => (name?.startsWith(prefix) ? [name] : []));
}

const settled = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

async function storedDocuments(): Promise<Record<string, unknown>[]> {
  const db = await opened(contentDatabase);
  try {
    // A tab that closed before deleting it can have left it empty.
    if (!db.objectStoreNames.contains('docs')) return [];
    return await settled(db.transaction('docs').objectStore('docs').getAll());
  } finally {
    db.close();
  }
}

type V1Read = { session?: V1Session; deletions?: boolean };

/**
 * The documents v1 kept in this browser for the account, if one is given, and for a guest its session names, without
 * RxDB's own fields, or undefined where v1 left no database. Nobody else's are returned, nor deleted ones, but for the
 * account's own with `deletions`.
 */
export async function v1Content(
  userId: string | undefined,
  { session = webSession(), deletions = false }: V1Read = {},
): Promise<ContentDocument[] | undefined> {
  const databases = await v1Databases();
  if (databases.length === 0) return undefined;
  if (!databases.includes(contentDatabase)) return [];
  const owners = guestsOf(session);
  if (userId !== undefined) owners.add(userId);
  return (await storedDocuments()).flatMap((row) => {
    // RxDB stores _deleted as '1' or '0', for IndexedDB to index it.
    const { _deleted: _d, _meta: _m, _rev: _r, _attachments: _a, ...fields } = row;
    const deleted = isDeleted(row);
    if (!owners.has(fields.userId) || (deleted && !(deletions && fields.userId === userId))) return [];
    return [{ ...fields, _deleted: deleted } as ContentDocument];
  });
}

// Reading v1's database waits behind a deletion still under way.
const readWithinMs = 5_000;

/** What a read of v1's database gives, or undefined if it takes too long. */
export function within<T>(work: Promise<T>): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((resolve) => (timer = setTimeout(() => resolve(undefined), readWithinMs)));
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

// An open can wait behind a deletion that another tab holds off.
async function inTime<T>(work: Promise<T>): Promise<T> {
  const done = await within(work.then((value) => ({ value })));
  if (!done) throw new Error('v1’s database took too long to open');
  return done.value;
}

const finished = (transaction: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });

type Row = { id?: unknown; userId?: unknown; contentType?: unknown; threadId?: unknown; updatedAt?: unknown; _deleted?: unknown };

const isDeleted = ({ _deleted }: Row) => _deleted === '1' || _deleted === true;

/** Deletes the rows `mine` says to, and returns whether it left any that `others` counts. */
async function eraseRows(db: IDBDatabase, mine: (row: Row) => boolean, others: (row: Row) => boolean): Promise<boolean> {
  let left = false;
  const stores = [...db.objectStoreNames];
  if (stores.length === 0) return false;
  const transaction = db.transaction(stores, 'readwrite');
  const done = finished(transaction);
  for (const store of stores) {
    const rows = transaction.objectStore(store).openCursor();
    rows.onsuccess = () => {
      const cursor = rows.result;
      if (!cursor) return;
      // Beside each document, RxDB keeps the copy it last synced as `docData`.
      const value = cursor.value as Row & { docData?: Row };
      const row = value.docData ?? value;
      if (mine(row)) cursor.delete();
      else if (others(row)) left = true;
      cursor.continue();
    };
  }
  await done;
  return left;
}

async function opened(name: string): Promise<IDBDatabase> {
  const open = indexedDB.open(name);
  // Opening a database that isn't there makes it.
  open.onupgradeneeded = () => open.transaction?.abort();
  return settled(open);
}

/**
 * Deletes what v1 kept in this browser for the account and for a guest its session names, even while a tab holds v1's
 * database open. A document is deleted only as it is in `leftovers`, as `v1Content` read it, since a tab with v1 still
 * open can have written it again or others since. The database goes too once it holds nothing of anyone's. It throws
 * if it can't be sure what is left, having deleted nothing of anyone else's.
 */
export async function eraseV1Content(userId: string, leftovers: ContentDocument[], session = webSession()): Promise<void> {
  const owners = guestsOf(session).add(userId);
  const names = await v1Databases();
  if (names.length === 0) return;
  const read = new Map<unknown, unknown>(leftovers.map((doc) => [doc.id, doc.updatedAt]));
  // Study AI's state names its thread, and only the thread names its owner.
  const threads = new Map<unknown, unknown>();
  if (names.includes(contentDatabase)) for (const row of await inTime(storedDocuments())) if (row.contentType === 'thread') threads.set(row.id, row.userId);
  const ownerOf = (row: Row) => row.userId ?? threads.get(row.threadId);
  const isRxDBs = (row: Row) => row.userId === undefined && row.contentType === undefined && row.threadId === undefined;
  let left = false;
  // The notes go last, as they are what shows on another try that there is more to delete.
  for (const name of names.sort((a, b) => Number(a === contentDatabase) - Number(b === contentDatabase))) {
    const opening = opened(name);
    const db = await inTime(opening).catch((error: unknown) => {
      opening.then((late) => late.close()).catch(() => {});
      throw error;
    });
    const wasRead = (row: Row) => name !== contentDatabase || isDeleted(row) || read.get(row.id) === row.updatedAt;
    try {
      const here = await eraseRows(
        db,
        (row) => (owners.has(ownerOf(row)) && wasRead(row)) || isRxDBs(row),
        (row) => ownerOf(row) !== undefined,
      );
      left ||= here;
    } finally {
      db.close();
    }
  }
  if (!left) await deleteV1Databases();
}

/**
 * Deletes a database unless it holds something of someone's, and returns whether it did. A deletion can't be called off
 * once asked for, and takes what is written before it runs. So this first asks for a new version, which runs once no
 * other tab can write, looks again then, and empties the database, so that v1 can't write to what is about to go. A tab
 * holding the database open delays that, until it closes.
 */
async function deleteUnlessHeld(name: string): Promise<boolean> {
  const found = (await indexedDB.databases()).find((database) => database.name === name);
  if (!found) return true;
  return new Promise<boolean>((resolve) => {
    const request = indexedDB.open(name, (found.version ?? 1) + 1);
    request.onblocked = () => resolve(false);
    request.onerror = () => resolve(false);
    request.onupgradeneeded = () => {
      const transaction = request.transaction!;
      for (const store of request.result.objectStoreNames) {
        const rows = transaction.objectStore(store).openCursor();
        rows.onsuccess = () => {
          const cursor = rows.result;
          if (!cursor) request.result.deleteObjectStore(store);
          else if ((cursor.value as Row).userId === undefined) cursor.continue();
          else transaction.abort();
        };
      }
    };
    request.onsuccess = () => {
      request.result.close();
      const deletion = indexedDB.deleteDatabase(name);
      deletion.onsuccess = deletion.onerror = deletion.onblocked = () => resolve(true);
    };
  });
}

/** Deletes v1's databases, the notes first, and the rest only once those have gone. */
async function deleteV1Databases(): Promise<void> {
  if (!(await deleteUnlessHeld(contentDatabase))) return;
  const rest = await v1Databases();
  // A tab with v1 open has made it again, and what it has written there is someone's.
  if (rest.includes(contentDatabase)) return;
  await Promise.all(
    rest.map(
      (name) =>
        new Promise<void>((resolve) => {
          const request = indexedDB.deleteDatabase(name);
          request.onsuccess = request.onerror = request.onblocked = () => resolve();
        }),
    ),
  );
}

const chosenChannel = 'memorylab-v1-leftovers';

/** Tells every other tab that the account's person chose what to keep of v1's notes. */
export function announceV1Chosen(userId: string) {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(chosenChannel);
  channel.postMessage(userId);
  channel.close();
}

/** Calls the listener when the account's person chooses in another tab. */
export function onV1Chosen(userId: string, listener: () => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  const channel = new BroadcastChannel(chosenChannel);
  channel.onmessage = ({ data }) => data === userId && listener();
  return () => channel.close();
}
