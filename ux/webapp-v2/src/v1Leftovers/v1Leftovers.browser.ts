import type { Page } from '@playwright/test';

import { expect, test } from '../storage/browser/fixtures';

const database = 'rxdb-dexie-memorylab--0--content';
const note = (id: string, userId: string, title: string) => ({ id, userId, contentType: 'note', title, content: '', createdAt: 100, updatedAt: 100, _deleted: '0' });

/** Writes rows in a database of v1's shape, and keeps it open as a tab with v1 open does, closing when asked to delete it. */
const openV1 = (page: Page, rows: unknown[]) =>
  page.evaluate(
    ([name, docs]) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open(name as string, 1);
        open.onupgradeneeded = () => open.result.createObjectStore('docs', { keyPath: 'id' });
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          db.onversionchange = () => db.close();
          const writing = db.transaction('docs', 'readwrite');
          for (const row of docs as unknown[]) writing.objectStore('docs').put(row);
          writing.oncomplete = () => resolve();
        };
      }),
    [database, rows] as const,
  );

/** The titles v1's database holds, or null once it is gone. */
const heldByV1 = (page: Page) =>
  page.evaluate(async (name) => {
    if (!(await indexedDB.databases()).some((found) => found.name === name)) return null;
    return new Promise<string[] | null>((resolve) => {
      const open = indexedDB.open(name);
      // Deleted since, and opening it would make it again.
      open.onupgradeneeded = () => open.transaction!.abort();
      open.onerror = () => resolve(null);
      open.onsuccess = () => {
        const rows = open.result.transaction('docs').objectStore('docs').getAll();
        rows.onsuccess = () => {
          open.result.close();
          resolve(rows.result.map((row: { title: string }) => row.title));
        };
      };
    });
  }, database);

test('what v1 kept for each person waits for them, whoever signs in first', async ({ tabs }) => {
  const v1 = await tabs.open({ hidden: true });
  await openV1(v1.page, [note('a', 'alice', 'Written offline'), note('b', 'bob', 'Never sent')]);

  const alice = await tabs.openApp('/', { user: 'alice' });
  await expect(alice.page.getByRole('listitem', { name: 'Written offline' })).toBeVisible();
  await expect(alice.page.getByRole('listitem', { name: 'Never sent' })).toHaveCount(0);
  await alice.page.getByRole('button', { name: 'Don’t add them' }).click();
  await expect(alice.page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await expect.poll(() => heldByV1(v1.page)).toEqual(['Never sent']);
  await alice.close();

  const bob = await tabs.openApp('/', { user: 'bob' });
  await expect(bob.page.getByRole('listitem', { name: 'Never sent' })).toBeVisible();
  await bob.page.getByRole('button', { name: 'Add 1 note' }).click();

  await expect(bob.page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await expect.poll(async () => (await bob.read('getDocument', 'bob', 'b'))?.title).toBe('Never sent');
  await expect.poll(() => heldByV1(v1.page)).toBe(null);
});
