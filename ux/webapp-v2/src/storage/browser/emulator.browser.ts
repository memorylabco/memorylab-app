import { editNote, getDocument, syncContent, type Database } from '@memorylab/storage';
import { openDatabase } from '@memorylab/storage/test/nodeDatabase';
import { randomUUID } from 'node:crypto';

import { expect, note, test } from './fixtures';

// The sync test host on the Cosmos DB emulator, as CI's Content API job starts it.
const host = process.env.CONTENT_API_URL;
const user = `v2-sync-${randomUUID()}`;

test.use({ upstream: host, apiUser: user });
test.skip(!host, 'Set CONTENT_API_URL to the sync test host, such as http://localhost:5080/api');

/** The phone, on ux/storage's sync client and better-sqlite3. */
function phone() {
  const db: Database = openDatabase(`phone-${user}.db`);
  const sync = () =>
    syncContent(db, user, (path, init) => {
      const headers = new Headers(init.headers);
      headers.set('X-USER-AUTH', `test-user:${user}`);
      return fetch(`${host}${path}`, { ...init, headers });
    });
  return { db, sync };
}

test('a note written in v2 with the network off reaches the phone once the browser reconnects, and an edit on the phone reaches v2', async ({
  api,
  tabs,
}) => {
  api.accept('v2-token');
  const v2 = await tabs.open({ token: 'v2-token', user });
  await expect(v2.finished).toHaveText('true');

  api.offline = true;
  await v2.write('createNote', user, 'n1', note('Written offline in v2'));
  await expect(v2.unsent).toHaveText('1');
  api.offline = false;
  await v2.online();
  await expect(v2.unsent).toHaveText('0');

  const { db, sync } = phone();
  await sync();
  expect(getDocument(db, user, 'n1')?.title).toBe('Written offline in v2');

  editNote(db, user, 'n1', note('Edited on the phone'));
  await sync();
  await v2.setVisible(false);
  await v2.setVisible(true);

  await expect.poll(async () => (await v2.read('getDocument', user, 'n1'))?.title).toBe('Edited on the phone');
});
