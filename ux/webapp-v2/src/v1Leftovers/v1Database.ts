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

/** The guests v1's session names: the guest signed in, or the one whose notes waited to be moved to an account. */
function v1Guests(): Set<unknown> {
  const guests = new Set<unknown>();
  const user = v1State('user') as { id?: unknown } | undefined;
  if (v1State('isAnonymous') === true && typeof user?.id === 'string') guests.add(user.id);
  const waiting = v1State('anonymousUserId');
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
    return await settled(db.transaction('docs').objectStore('docs').getAll());
  } finally {
    db.close();
  }
}

/**
 * The documents v1 kept in this browser for the account and for a guest its session names, without RxDB's own fields,
 * or undefined where v1 left no database. Nobody else's are returned, nor deleted ones.
 */
export async function v1Content(userId: string): Promise<ContentDocument[] | undefined> {
  const databases = await v1Databases();
  if (databases.length === 0) return undefined;
  if (!databases.includes(contentDatabase)) return [];
  const owners = v1Guests().add(userId);
  return (await storedDocuments()).flatMap((row) => {
    // RxDB stores _deleted as '1' or '0', for IndexedDB to index it.
    const { _deleted, _meta: _m, _rev: _r, _attachments: _a, ...fields } = row;
    if (_deleted === '1' || _deleted === true || !owners.has(fields.userId)) return [];
    return [{ ...fields, _deleted: false } as ContentDocument];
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

const finished = (transaction: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });

/** Deletes every row but those of someone not among `owners`, and returns whether any of those are left. */
async function eraseRows(db: IDBDatabase, owners: Set<unknown>): Promise<boolean> {
  let others = false;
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
      const row = cursor.value as { userId?: unknown; docData?: { userId?: unknown } };
      const owner = row.userId ?? row.docData?.userId;
      if (typeof owner === 'string' && !owners.has(owner)) others = true;
      else cursor.delete();
      cursor.continue();
    };
  }
  await done;
  return others;
}

async function opened(name: string): Promise<IDBDatabase> {
  const open = indexedDB.open(name);
  // Opening a database that isn't there makes it.
  open.onupgradeneeded = () => open.transaction?.abort();
  return settled(open);
}

const deleteDatabase = (name: string) =>
  new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error(`${name} is still open`));
  });

/**
 * Deletes what v1 kept in this browser for the account and for a guest its session names, even while a tab holds v1's
 * database open. It returns whether anyone else's is left, and throws if any of theirs may be. With `unread`, a
 * database that can't be opened is deleted whole, with anyone else's notes in it.
 */
export async function eraseV1Content(userId: string, { unread = false } = {}): Promise<boolean> {
  const owners = v1Guests().add(userId);
  let others = false;
  // The notes go last, as they are what shows on another try that there is more to delete.
  const names = (await v1Databases()).sort((a, b) => Number(a === contentDatabase) - Number(b === contentDatabase));
  for (const name of names) {
    // An open can wait behind a deletion that another tab holds off.
    const opening = opened(name);
    const db = await within(opening).catch((error: unknown) => {
      if (!unread) throw error;
    });
    if (!db) {
      opening.then((late) => late.close()).catch(() => {});
      if (!unread) throw new Error(`${name} took too long to open`);
      await deleteDatabase(name);
      continue;
    }
    try {
      others = (await eraseRows(db, owners)) || others;
    } finally {
      db.close();
    }
  }
  return others;
}

/** Deletes v1's database. A tab still holding it open delays that until it closes. */
export async function deleteV1Content(): Promise<void> {
  await Promise.all(
    (await v1Databases()).map(
      (name) =>
        new Promise<void>((resolve) => {
          const request = indexedDB.deleteDatabase(name);
          request.onsuccess = request.onerror = request.onblocked = () => resolve();
        }),
    ),
  );
}

const chosenChannel = 'memorylab-v1-leftovers';

/** Tells every other tab that the person chose what to keep of v1's notes. */
export function announceV1Chosen() {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(chosenChannel);
  channel.postMessage('chosen');
  channel.close();
}

/** Calls the listener when the person chooses in another tab. */
export function onV1Chosen(listener: () => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  const channel = new BroadcastChannel(chosenChannel);
  channel.onmessage = () => listener();
  return () => channel.close();
}
