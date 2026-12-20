import type { ContentDocument } from '@memorylab/core';

// v1 kept its content in RxDB's Dexie storage, which gives each collection an IndexedDB database of its own, named
// `rxdb-dexie-<database>--<schema version>--<collection>`.
const prefix = 'rxdb-dexie-memorylab--';
const contentDatabase = `${prefix}0--content`;

// v1 synced each account through a replication named `content-sync-<userId>`, whose state RxDB keeps in a collection
// named after a SHA-256 of the collection's name and the replication's. A guest's content never synced.
async function syncedDatabase(userId: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`content-content-sync-${userId}`));
  const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${prefix}0--rx-replication-meta-${hash}`;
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
 * The documents v1 kept in this browser for the account and for any guest, without RxDB's own fields, or undefined
 * where v1 left no database. Another account's are left out, as are deleted ones.
 */
export async function v1Content(userId: string): Promise<ContentDocument[] | undefined> {
  const databases = await v1Databases();
  if (databases.length === 0) return undefined;
  if (!databases.includes(contentDatabase)) return [];
  const live = (await storedDocuments()).flatMap((stored) => {
    // RxDB stores _deleted as '1' or '0', for IndexedDB to index it.
    const { _deleted, _meta: _m, _rev: _r, _attachments: _a, ...fields } = stored;
    return _deleted === '1' || _deleted === true ? [] : [{ ...fields, _deleted: false } as ContentDocument];
  });
  const owners = [...new Set(live.map((doc) => doc.userId))];
  const synced = new Set<unknown>();
  for (const owner of owners) {
    if (typeof owner === 'string' && owner !== userId && databases.includes(await syncedDatabase(owner))) synced.add(owner);
  }
  return live.filter((doc) => !synced.has(doc.userId));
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
