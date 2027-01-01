import { sql } from 'drizzle-orm';
import { expect, test } from 'vitest';

import { changedByLaterRelease, lacksChanges, openDatabase as migrate } from './database';
import { openDatabase, openDriver } from './test/nodeDatabase';

test('a database this release made, or one with nothing in it yet, was not changed by a later release', () => {
  expect(changedByLaterRelease(openDriver('empty.db'))).toBe(false);
  expect(changedByLaterRelease(openDatabase('own.db'))).toBe(false);
});

test('a database with a migration after this release’s last was changed by a later release', () => {
  const db = openDatabase('later.db');

  db.run(sql`insert into __drizzle_migrations (hash, created_at) values ('', ${Date.parse('2100-01-01')})`);

  expect(changedByLaterRelease(db)).toBe(true);
});

test('a database from an earlier release was not changed by a later one', () => {
  const db = openDriver('earlier.db');
  migrate(db);
  db.run(sql`delete from __drizzle_migrations where created_at = (select max(created_at) from __drizzle_migrations)`);

  expect(changedByLaterRelease(db)).toBe(false);
});

test('a database this release has opened lacks none of its changes, and a new or earlier one does', () => {
  const earlier = openDatabase('before.db');
  earlier.run(sql`delete from __drizzle_migrations where created_at = (select max(created_at) from __drizzle_migrations)`);

  expect(lacksChanges(openDatabase('current.db'))).toBe(false);
  expect(lacksChanges(openDriver('new.db'))).toBe(true);
  expect(lacksChanges(earlier)).toBe(true);
});
