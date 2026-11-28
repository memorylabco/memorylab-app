import { drizzle } from 'drizzle-orm/expo-sqlite';
import { openDatabaseSync } from 'expo-sqlite';

import * as schema from '@memorylab/storage/schema';

export function openDriver(name: string) {
  return drizzle(openDatabaseSync(name), { schema });
}
