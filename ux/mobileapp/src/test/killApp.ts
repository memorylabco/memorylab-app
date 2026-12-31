import type { Database } from '@memorylab/storage';
import { sql } from 'drizzle-orm';
import { cleanup, waitFor } from 'expo-router/testing-library';

const { openPages }: typeof import('../../__mocks__/react-native-webview') = require('react-native-webview');

/** Closes the app as iOS does one left in the background, which can write nothing to the phone as it goes. */
export async function killApp(db: Database) {
  db.run(sql`pragma query_only = on`);
  try {
    await cleanup();
    await waitFor(() => {
      if (openPages.size > 0) throw new Error('The editor is still open');
    });
  } finally {
    db.run(sql`pragma query_only = off`);
  }
}
