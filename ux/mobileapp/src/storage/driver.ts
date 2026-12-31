import { drizzle, ExpoSQLitePreparedQuery } from 'drizzle-orm/expo-sqlite';
import { openDatabaseSync } from 'expo-sqlite';

import * as schema from '@memorylab/storage/schema';

type Query = { fields?: unknown; customResultMapper?: unknown; all(values?: Record<string, unknown>): unknown };

// Drizzle reads a raw query's first row and leaves the rest unread. SQLite then counts it as in progress until it is
// garbage collected, and refuses to vacuum.
const { get } = ExpoSQLitePreparedQuery.prototype;
ExpoSQLitePreparedQuery.prototype.get = function (this: Query, values?: Record<string, unknown>) {
  if (this.fields || this.customResultMapper) return get.call(this as never, values);
  const [row] = this.all(values) as unknown[];
  return row ?? null;
} as typeof get;

export function openDriver(name: string) {
  return drizzle(openDatabaseSync(name), { schema });
}
