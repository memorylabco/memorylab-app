import type { ContentDocument } from '@memorylab/core';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { vi } from 'vitest';

// The schemas v1 made its collections with.
const contentSchema = {
  version: 0,
  primaryKey: 'id',
  type: 'object',
  properties: {
    id: { type: 'string', maxLength: 100 },
    userId: { type: 'string', maxLength: 100 },
    contentType: { type: 'string', maxLength: 50 },
    createdAt: { type: 'number', minimum: 0 },
    updatedAt: { type: 'number', minimum: 0 },
    _deleted: { type: 'boolean' },
  },
  required: ['id', 'contentType', 'updatedAt'],
};

const checkpointStoreSchema = {
  version: 0,
  primaryKey: 'id',
  type: 'object',
  properties: {
    id: { type: 'string', maxLength: 350 },
    threadId: { type: 'string', maxLength: 100 },
    checkpointNs: { type: 'string', maxLength: 200 },
    checkpointId: { type: 'string', maxLength: 100 },
    checkpoint: { type: 'string' },
    checkpointMetadata: { type: 'string' },
  },
  required: ['id', 'threadId', 'checkpointNs', 'checkpointId', 'checkpoint', 'checkpointMetadata'],
  indexes: ['threadId'],
};

const checkpointWriteSchema = {
  version: 0,
  primaryKey: 'id',
  type: 'object',
  properties: {
    id: { type: 'string', maxLength: 300 },
    threadId: { type: 'string', maxLength: 100 },
    checkpointId: { type: 'string', maxLength: 100 },
    taskId: { type: 'string', maxLength: 100 },
    idx: { type: 'integer', minimum: 0 },
    channel: { type: 'string', maxLength: 100 },
    type: { type: 'string', maxLength: 100 },
    value: { type: 'string' },
  },
  required: ['id', 'threadId', 'checkpointId', 'taskId', 'idx', 'channel', 'type', 'value'],
  indexes: ['threadId', ['threadId', 'checkpointId']],
};

export type V1Document = Pick<ContentDocument, 'id' | 'userId' | 'contentType'> & Record<string, unknown>;

/**
 * Gives the test a fresh IndexedDB, and opens v1's database in it as v1 does: RxDB named `memorylab` on Dexie, whose
 * content syncs through `replicateRxCollection` as `content-sync-<userId>`. Close it before the app reads it, as v1
 * is gone by then.
 */
export async function v1Browser() {
  const indexedDB = new IDBFactory();
  vi.stubGlobal('indexedDB', indexedDB);
  vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  // RxDB's Dexie storage keeps each Dexie database it opened for the life of its module.
  vi.resetModules();
  const { addRxPlugin, createRxDatabase } = await import('rxdb');
  const { getRxStorageDexie } = await import('rxdb/plugins/storage-dexie');
  const { replicateRxCollection } = await import('rxdb/plugins/replication');
  const { RxDBLeaderElectionPlugin } = await import('rxdb/plugins/leader-election');
  const { RxDBQueryBuilderPlugin } = await import('rxdb/plugins/query-builder');
  const { RxDBUpdatePlugin } = await import('rxdb/plugins/update');
  addRxPlugin(RxDBQueryBuilderPlugin);
  addRxPlugin(RxDBUpdatePlugin);
  addRxPlugin(RxDBLeaderElectionPlugin);

  const db = await createRxDatabase({
    name: 'memorylab',
    storage: getRxStorageDexie({ indexedDB, IDBKeyRange }),
    multiInstance: true,
    eventReduce: true,
    allowSlowCount: true,
  });
  await db.addCollections({
    checkpoint_store: { schema: checkpointStoreSchema as never },
    checkpoint_writes: { schema: checkpointWriteSchema as never },
    content: {
      schema: contentSchema as never,
      conflictHandler: {
        isEqual: (a: ContentDocument, b: ContentDocument) => a.updatedAt === b.updatedAt && a.serverEtag === b.serverEtag,
        resolve: async (i: { newDocumentState: ContentDocument; realMasterState: ContentDocument }) =>
          i.newDocumentState.updatedAt > i.realMasterState.updatedAt ? i.newDocumentState : i.realMasterState,
      },
    },
  });
  const content = db.content;

  return {
    /** Saves a new document, as v1's hooks insert one. */
    async insert(doc: V1Document) {
      const now = Date.now();
      await content.insert({ createdAt: now, updatedAt: now, ...doc });
    },
    /** Changes a document, as v1's hooks patch one. */
    async edit(id: string, changes: Record<string, unknown>) {
      const doc = await content.findOne(id).exec();
      await doc!.patch({ ...changes, updatedAt: Date.now() });
    },
    async remove(id: string) {
      const doc = await content.findOne(id).exec();
      await doc!.patch({ _deleted: true, updatedAt: Date.now() });
    },
    /**
     * Signs an account in to v1, which syncs its content: it pulls the server's documents and pushes the account's
     * local ones, as v1's handlers do. The sync stops after, so later edits stay unsent.
     */
    async sync(userId: string, server: ContentDocument[]) {
      let pulled = false;
      const replication = replicateRxCollection<ContentDocument, { token: string | null }>({
        collection: content,
        replicationIdentifier: `content-sync-${userId}`,
        live: false,
        pull: {
          handler: async (checkpoint) => {
            const documents = pulled ? [] : server;
            pulled = true;
            return { documents, checkpoint: { token: documents.length > 0 ? 'pulled' : (checkpoint?.token ?? null) } };
          },
          batchSize: 100,
        },
        push: {
          handler: async () => [],
          batchSize: 50,
        },
      });
      await replication.awaitInitialReplication();
      await replication.cancel();
    },
    /** Keeps where a Study AI thread had got to, which v1 never sent. */
    async checkpoint(threadId: string) {
      const checkpoint = { threadId, checkpointNs: 'agent', checkpointId: 'c1', checkpoint: `{"of":"${threadId}"}`, checkpointMetadata: '{}' };
      await db.checkpoint_store.insert({ id: `${threadId}|agent`, ...checkpoint });
    },
    async close() {
      await db.close();
    },
  };
}

// v1 kept its session in localStorage: objects as JSON, anything else as a string.
const saveState = (key: string, value: unknown) =>
  localStorage.setItem(key, typeof value === 'object' ? JSON.stringify(value) : String(value));

/** What v1 keeps in localStorage when a person starts as a guest. */
export function v1GuestSession(userId: string) {
  saveState('user', { id: userId, email: '', name: '', picture: '', aiCredit: 10 });
  saveState('isAnonymous', true);
}

/**
 * What v1 keeps in localStorage when a guest signs in to an account, while the guest's notes wait for the person to
 * say whether to move them to the account.
 */
export function v1SignInOverGuest(guestId: string, userId: string) {
  saveState('user', { id: userId, email: 'ada@example.com', name: 'Ada', picture: '', aiCredit: 10 });
  saveState('isAnonymous', false);
  saveState('anonymousUserId', guestId);
}

/** The names of this browser's IndexedDB databases. */
export async function databaseNames(): Promise<string[]> {
  return (await indexedDB.databases()).map((database) => database.name!).sort();
}

const settled = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

/** Everything in every IndexedDB database, as the next person at this computer could read it. */
export async function inIndexedDB(): Promise<string> {
  const all: unknown[] = [];
  for (const name of await databaseNames()) {
    const db = await settled(indexedDB.open(name));
    for (const store of db.objectStoreNames) all.push(await settled(db.transaction(store).objectStore(store).getAll()));
    db.close();
  }
  return JSON.stringify(all);
}

/** The database v1 kept its notes in. */
export const v1Notes = 'rxdb-dexie-memorylab--0--content';

/** v1's notes, held open as a tab with v1 open holds them. */
export const openV1 = () => settled(indexedDB.open(v1Notes));

/** Writes a document as a tab with v1 open does, now. */
export async function writeInOpenV1(doc: V1Document, held?: IDBDatabase) {
  const db = held ?? (await openV1());
  const now = Date.now() + 1;
  await settled(db.transaction('docs', 'readwrite').objectStore('docs').put({ createdAt: now, updatedAt: now, _deleted: '0', ...doc }));
  if (!held) db.close();
}
