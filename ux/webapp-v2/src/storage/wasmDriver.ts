import sqlite3InitModule, { type Database as WasmDatabase, type SAHPoolUtil } from '@sqlite.org/sqlite-wasm';
import * as drizzle from 'drizzle-orm';
import {
  createTableRelationsHelpers,
  entityKind,
  extractTablesRelationalConfig,
  fillPlaceholders,
  sql,
  type Query,
  type TablesRelationalConfig,
} from 'drizzle-orm';
import {
  BaseSQLiteDatabase,
  SQLitePreparedQuery,
  SQLiteSession,
  SQLiteSyncDialect,
  SQLiteTransaction,
  type SelectedFieldsOrdered,
  type SQLiteExecuteMethod,
  type SQLiteTransactionConfig,
} from 'drizzle-orm/sqlite-core';
import type { Database } from '@memorylab/storage';
import * as schema from '@memorylab/storage/schema';

// Drizzle's own drivers use it, but its types leave it out.
const { mapResultRow } = drizzle as unknown as {
  mapResultRow: (fields: SelectedFieldsOrdered, row: unknown[], joinsNotNullableMap?: Record<string, boolean>) => unknown;
};

// The library's default, more than the database and its journal need.
const capacity = 6;

/**
 * Takes a file handle for every file in the database's pool, which only one worker in the origin can hold at once.
 * A pool another worker holds, or held until a moment ago, fails to install.
 */
export async function installPool(name: string): Promise<SAHPoolUtil> {
  const sqlite = await sqlite3InitModule();
  // The library's types leave out forceReinitIfPreviouslyFailed.
  const options = {
    name: 'opfs-sahpool',
    directory: `.${name}`,
    clearOnInit: false,
    initialCapacity: capacity,
    // Without these a failed install deletes the pool, and a retry returns the cached failure.
    preserveOnInitFailure: true,
    forceReinitIfPreviouslyFailed: true,
  };
  return sqlite.installOpfsSAHPoolVfs(options);
}

/**
 * Makes the files an installed pool lacks. The library makes them only for a pool with none, so a worker ended while
 * making them leaves too few for a journal.
 */
export async function fillPool(pool: SAHPoolUtil) {
  await pool.reserveMinimumCapacity(capacity);
}

// What a clearing keeps of the database, until it is the database.
const keptFile = '/kept.db';

/** Opens the database, first finishing a clearing that a closed tab left half done. */
export function openFile(pool: SAHPoolUtil, file: string): WasmDriver {
  const files = pool.getFileNames();
  // The database is deleted only once the kept copy is whole.
  if (!files.includes(file) && files.includes(keptFile)) pool.importDb(file, pool.exportFile(keptFile));
  pool.unlink(keptFile);
  return openDriver(pool, file);
}

/** Copies the rows the database still has to a new file, without the text its own file holds of rows deleted from it. */
export function keepRows(pool: SAHPoolUtil, driver: WasmDriver) {
  pool.unlink(keptFile);
  driver.run(sql`vacuum into ${keptFile}`);
}

/** Deletes the closed database's file, and opens the copy `keepRows` made in its place. */
export function replaceFile(pool: SAHPoolUtil, file: string): WasmDriver {
  pool.unlink(file);
  return openFile(pool, file);
}

type Row = unknown[];
type RunResult = { changes: number };
type Config = { type: 'sync'; run: RunResult; all: unknown; get: unknown; values: Row[]; execute: unknown };
type Relational = { fullSchema: Record<string, unknown>; schema: TablesRelationalConfig; tableNamesMap: Record<string, string> };
type CustomResultMapper = (rows: Row[]) => unknown;

const bound = (params: unknown[]) => (params.length ? { bind: params as never } : {});

function rowsOf(client: WasmDatabase, query: Query, params: unknown[], rowMode: 'array' | 'object') {
  return client.exec({ sql: query.sql, ...bound(params), rowMode, returnValue: 'resultRows' }) as never[];
}

class WasmPreparedQuery extends SQLitePreparedQuery<Config> {
  static readonly [entityKind] = 'WasmSQLitePreparedQuery';
  // Drizzle sets this on the query after preparing a select with joins.
  joinsNotNullableMap?: Record<string, boolean>;

  constructor(
    private client: WasmDatabase,
    query: Query,
    private fields: SelectedFieldsOrdered | undefined,
    executeMethod: SQLiteExecuteMethod,
    private arrayMode: boolean,
    private customResultMapper?: CustomResultMapper,
  ) {
    super('sync', executeMethod, query);
  }

  private params(placeholderValues?: Record<string, unknown>) {
    return fillPlaceholders(this.query.params, placeholderValues ?? {});
  }

  run(placeholderValues?: Record<string, unknown>): RunResult {
    this.client.exec({ sql: this.query.sql, ...bound(this.params(placeholderValues)) });
    return { changes: this.client.changes() };
  }

  all(placeholderValues?: Record<string, unknown>): unknown {
    if (!this.fields && !this.customResultMapper) {
      return rowsOf(this.client, this.query, this.params(placeholderValues), 'object');
    }
    const rows = this.values(placeholderValues);
    if (this.customResultMapper) return this.customResultMapper(rows);
    return rows.map((row) => mapResultRow(this.fields!, row, this.joinsNotNullableMap));
  }

  get(placeholderValues?: Record<string, unknown>): unknown {
    if (!this.fields && !this.customResultMapper) {
      return rowsOf(this.client, this.query, this.params(placeholderValues), 'object')[0];
    }
    const rows = this.values(placeholderValues);
    if (!rows[0]) return undefined;
    if (this.customResultMapper) return this.customResultMapper(rows);
    return mapResultRow(this.fields!, rows[0], this.joinsNotNullableMap);
  }

  values(placeholderValues?: Record<string, unknown>): Row[] {
    return rowsOf(this.client, this.query, this.params(placeholderValues), 'array');
  }

  isResponseInArrayMode() {
    return this.arrayMode;
  }
}

class WasmSession extends SQLiteSession<'sync', RunResult, Record<string, unknown>, TablesRelationalConfig> {
  static readonly [entityKind] = 'WasmSQLiteSession';

  constructor(
    private client: WasmDatabase,
    private sqliteDialect: SQLiteSyncDialect,
    private relational: Relational,
  ) {
    super(sqliteDialect);
  }

  prepareQuery(
    query: Query,
    fields: SelectedFieldsOrdered | undefined,
    executeMethod: SQLiteExecuteMethod,
    isResponseInArrayMode: boolean,
    customResultMapper?: CustomResultMapper,
  ) {
    return new WasmPreparedQuery(this.client, query, fields, executeMethod, isResponseInArrayMode, customResultMapper);
  }

  transaction<T>(transaction: (tx: WasmTransaction) => T, config: SQLiteTransactionConfig = {}): T {
    const tx = new WasmTransaction(this.sqliteDialect, this, this.relational);
    this.run(sql.raw(`begin${config.behavior ? ' ' + config.behavior : ''}`));
    try {
      const result = transaction(tx);
      this.run(sql`commit`);
      return result;
    } catch (err) {
      this.run(sql`rollback`);
      throw err;
    }
  }
}

class WasmTransaction extends SQLiteTransaction<'sync', RunResult, Record<string, unknown>, TablesRelationalConfig> {
  static readonly [entityKind] = 'WasmSQLiteTransaction';

  constructor(
    private sqliteDialect: SQLiteSyncDialect,
    private wasmSession: WasmSession,
    private relational: Relational,
    nestedIndex = 0,
  ) {
    super('sync', sqliteDialect, wasmSession, relational, nestedIndex);
  }

  transaction<T>(transaction: (tx: WasmTransaction) => T): T {
    const name = `sp${this.nestedIndex}`;
    const tx = new WasmTransaction(this.sqliteDialect, this.wasmSession, this.relational, this.nestedIndex + 1);
    this.wasmSession.run(sql.raw(`savepoint ${name}`));
    try {
      const result = transaction(tx);
      this.wasmSession.run(sql.raw(`release savepoint ${name}`));
      return result;
    } catch (err) {
      this.wasmSession.run(sql.raw(`rollback to savepoint ${name}`));
      throw err;
    }
  }
}

export type WasmDriver = Database & { $client: WasmDatabase };

/** Opens a database file in the pool on Drizzle, as the phone's driver.ts does on expo-sqlite. */
export function openDriver(pool: SAHPoolUtil, file: string): WasmDriver {
  const client = new pool.OpfsSAHPoolDb(file);
  const dialect = new SQLiteSyncDialect();
  const tables = extractTablesRelationalConfig(schema, createTableRelationsHelpers);
  const relational = { fullSchema: schema, schema: tables.tables, tableNamesMap: tables.tableNamesMap };
  const session = new WasmSession(client, dialect, relational);
  const db = new BaseSQLiteDatabase('sync', dialect, session, relational) as unknown as WasmDriver;
  db.$client = client;
  return db;
}
