import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { vi } from 'vitest';
import left from '../v1Leftovers/fixtures/1.2.13.json';
import type { installChrome } from './fakeChrome';

type Row = Record<string, unknown> & { id: string };
type Databases = { name: string; version: number; stores: { name: string; keyPath: unknown; autoIncrement: boolean; indexes: unknown[]; rows: unknown[] }[] }[];

/** Makes databases as they were read from a browser. It also runs inside Chrome, so it can use nothing from outside itself. */
export async function makeDatabases(databases: Databases) {
  for (const { name, version, stores } of databases) {
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open(name, version);
      open.onerror = () => reject(open.error);
      open.onupgradeneeded = () => {
        for (const { name, keyPath, autoIncrement, indexes, rows } of stores) {
          const store = open.result.createObjectStore(name, { keyPath: keyPath as string | string[], autoIncrement });
          for (const { name, keyPath, ...options } of indexes as { name: string; keyPath: string | string[]; unique: boolean; multiEntry: boolean }[]) {
            store.createIndex(name, keyPath, options);
          }
          for (const row of rows) store.put(row);
        }
      };
      open.onsuccess = () => {
        open.result.close();
        resolve();
      };
    });
  }
}

const notes = 'rxdb-dexie-memorylab--0--content';
/** The guest who wrote what is in the fixture. */
export const guest = left.local.user.id;

const settled = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

async function inNotes<T>(mode: IDBTransactionMode, work: (docs: IDBObjectStore) => IDBRequest<T>) {
  const db = await settled(indexedDB.open(notes));
  const result = await settled(work(db.transaction('docs', mode).objectStore('docs')));
  db.close();
  return result;
}

export function noDatabases() {
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('IDBKeyRange', IDBKeyRange);
}

/**
 * What the Web Store's 1.2.13 left in Chrome, recorded after a guest used it: the deck Economics, with the note
 * Opportunity cost, revised once; the note Sunk cost, in no deck; the page Week 1 reading; and a deleted note.
 */
export async function leftBy1213(browser: ReturnType<typeof installChrome>) {
  noDatabases();
  await makeDatabases(left.databases);
  for (const [key, value] of Object.entries(left.local)) browser.stored.set(key, value);

  const rows = () => inNotes<Row[]>('readonly', (docs) => docs.getAll());
  const v1 = {
    rows,
    /** The ids 1.2.13 gave them, by their titles. */
    ids: Object.fromEntries((await rows()).map(({ id, title }) => [title, id])) as Record<string, string>,
    /** Writes a document as 1.2.13 stores it. */
    write: (doc: Row) => inNotes('readwrite', (docs) => docs.put({ createdAt: 100, updatedAt: 100, _deleted: '0', _meta: { lwt: 100.01 }, _attachments: {}, _rev: '1-a', ...doc })),
    async change(title: string, fields: Record<string, unknown>) {
      const row = (await rows()).find((each) => each.title === title)!;
      await v1.write({ ...row, ...fields });
    },
    async titles() {
      if (!(await indexedDB.databases()).some(({ name }) => name === notes)) return [];
      return (await rows()).filter(({ _deleted, title }) => title && _deleted === '0').map(({ title }) => title as string).sort();
    },
    /** Someone signed in to 1.2.13 with an account, who wrote everything in the fixture. */
    async belongsTo(userId: string) {
      for (const row of await rows()) await v1.write({ ...row, userId });
      browser.stored.set('isAnonymous', false);
      browser.stored.set('user', { ...left.local.user, id: userId, email: 'someone@example.com' });
    },
  };
  return v1;
}
