import Sqlite from 'better-sqlite3';
import { renderRouter, screen } from 'expo-router/testing-library';

import { appDatabaseName } from './storage/appDatabase';
import { databasePath } from './storage/nodeDriver';
import { signedIn } from './test/signedIn';

beforeEach(signedIn);

test('the app opens on a home screen titled Memory Lab', async () => {
  await renderRouter('./src/app');

  expect(screen).toHavePathname('/');
  expect(await screen.findByRole('header', { name: 'Memory Lab' })).toBeVisible();
});

test('the app creates its database tables when it starts', async () => {
  await renderRouter('./src/app');
  await screen.findByRole('header', { name: 'Memory Lab' });

  const tables = new Sqlite(databasePath(appDatabaseName))
    .prepare("select name from sqlite_master where type = 'table'")
    .all();
  expect(tables).toContainEqual({ name: 'content' });
});
