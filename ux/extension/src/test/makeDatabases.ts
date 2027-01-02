/** IndexedDB databases, as read whole from a browser. */
export type Databases = { name: string; version: number; stores: { name: string; keyPath: unknown; autoIncrement: boolean; indexes: unknown[]; rows: unknown[] }[] }[];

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
