// Stands in for expo-sqlite's native side on Node's own SQLite. Like it, and unlike better-sqlite3, it leaves a statement
// at its first row once that is read, which SQLite counts as still in progress.
type Row = Record<string, unknown> | unknown[];
type Statement = { iterate(...params: unknown[]): Iterator<Row>; setReturnArrays(on: boolean): void };
type NodeDatabase = { prepare(sql: string): Statement & { get(): Record<string, number> }; exec(sql: string): void };

const { DatabaseSync } = require('node:sqlite') as { DatabaseSync: new (path: string) => NodeDatabase };

const plain = (row: Row) => (Array.isArray(row) ? row : { ...row });

export function fakeExpoSqlite(pathOf: (name: string) => string) {
  return {
    openDatabaseSync(name: string) {
      const db = new DatabaseSync(pathOf(name));
      const execute = (sql: string, params: unknown[], raw: boolean) => {
        const statement = db.prepare(sql);
        statement.setReturnArrays(raw);
        const rows = statement.iterate(...params);
        const first = rows.next();
        return {
          changes: db.prepare('select changes() as n').get().n,
          lastInsertRowId: db.prepare('select last_insert_rowid() as n').get().n,
          getFirstSync: () => (first.done ? null : plain(first.value)),
          getAllSync() {
            const all: Row[] = [];
            for (let row = first; !row.done; row = rows.next()) all.push(plain(row.value));
            return all;
          },
        };
      };
      return {
        execSync: (sql: string) => db.exec(sql),
        prepareSync: (sql: string) => ({
          executeSync: (params: unknown[] = []) => execute(sql, params, false),
          executeForRawResultSync: (params: unknown[] = []) => execute(sql, params, true),
        }),
      };
    },
  };
}
