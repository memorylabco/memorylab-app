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
  const open = indexedDB.open(contentDatabase);
  // Opening a database that isn't there makes it.
  open.onupgradeneeded = () => open.transaction?.abort();
  const db = await settled(open);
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

const chosenKey = 'memorylab-v1-leftovers-chosen';
const chosenChannel = 'memorylab-v1-leftovers';

/** Whether a person has chosen, in any tab, what to keep of v1's notes in this browser. */
export function v1Chosen(): boolean {
  try {
    return localStorage.getItem(chosenKey) !== null;
  } catch {
    return false;
  }
}

/**
 * Keeps what the person chose and records that they chose, unless they had already chosen in another tab. Returns
 * whether this choice was the one recorded. Only one tab at a time can choose.
 */
export async function chooseV1Leftovers(keep: () => Promise<void>): Promise<boolean> {
  const choose = async () => {
    if (v1Chosen()) return false;
    await keep();
    try {
      localStorage.setItem(chosenKey, new Date().toISOString());
    } catch {
      // Where site data is blocked, v1's database can't be read either.
    }
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(chosenChannel);
      channel.postMessage('chosen');
      channel.close();
    }
    return true;
  };
  return typeof navigator !== 'undefined' && navigator.locks ? navigator.locks.request(chosenChannel, choose) : choose();
}

/** Calls the listener when the person chooses in another tab. */
export function onV1Chosen(listener: () => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  const channel = new BroadcastChannel(chosenChannel);
  channel.onmessage = () => listener();
  return () => channel.close();
}
