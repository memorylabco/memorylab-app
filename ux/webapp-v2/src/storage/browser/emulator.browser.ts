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

test.describe('an account deleted while a request is on the server', () => {
  // A deleted account can't push again, so each run deletes one of its own.
  test.use({ apiUser: async ({}, use) => use(`v2-delete-${randomUUID()}`) });

  const testHost = (path: string, method = 'POST') => fetch(`${host}/test${path}`, { method });

  test('a push the server took before the deletion, from a tab that lost the database meanwhile, leaves nothing on the server', async ({
    api,
    apiUser: deleted,
    tabs,
  }) => {
    api.accept('token-a', 'token-b');
    const a = await tabs.openApp('/', { token: 'token-a', user: deleted });
    await a.holds();
    await expect.poll(async () => (await a.read('syncStatus', deleted)).finished).toBe(true);

    await testHost(`/hold-next-write/${deleted}`);
    await a.write('createNote', deleted, 'n1', note('Sent before the deletion'));
    await expect.poll(async () => (await testHost(`/held/${deleted}`, 'GET')).json()).toBe(true);
    await a.fire('delete', 'deleteAccount');
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(api.received.map((request) => request.path)).not.toContain('/account/delete');
    await tabs.openApp('/', { token: 'token-b', user: deleted });

    expect(await a.settled('delete')).toMatchObject({ ok: true });
    await testHost(`/release/${deleted}`);
    await expect.poll(() => api.inFlight()).toBe(0);

    const pulled = await fetch(`${host}/sync/pull`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-USER-AUTH': `test-user:${deleted}` },
      body: JSON.stringify({ checkpoint: null, batchSize: 100 }),
    });
    expect(((await pulled.json()).documents as { id: string }[]).map((document) => document.id)).toEqual([]);
  });
});
