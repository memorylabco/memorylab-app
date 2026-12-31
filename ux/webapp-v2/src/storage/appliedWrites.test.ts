import { openDatabase, type Database } from '@memorylab/storage';
import * as schema from '@memorylab/storage/schema';
import Sqlite from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { beforeEach, expect, test } from 'vitest';

import { applyOnce, openAppliedWrites } from './appliedWrites';

const hour = 60 * 60 * 1000;
const day = 24 * hour;
const sentAt = Date.parse('2027-03-01T09:00:00.000Z');
const call = (kept = false) => ({ id: 'write-1', name: 'createDeck', args: [], sentAt, ...(kept ? { kept } : {}) });

let db: Database;
let applied: number;
const write = () => ({ number: ++applied });

beforeEach(() => {
  db = openDatabase(drizzle(new Sqlite(':memory:'), { schema }) as unknown as Database);
  openAppliedWrites(db, sentAt);
  applied = 0;
});

test('a write sent again gets the first one’s result, and is applied once', () => {
  expect(applyOnce(db, call(), write, sentAt)).toEqual({ number: 1 });

  expect(applyOnce(db, call(), write, sentAt + hour)).toEqual({ number: 1 });

  expect(applied).toBe(1);
});

test('a write is refused more than an hour after it was sent', () => {
  expect(() => applyOnce(db, call(), write, sentAt + hour + 1)).toThrow('too old');

  expect(applied).toBe(0);
});

test('a write sent again once its result is gone is refused, not answered with nothing', () => {
  applyOnce(db, call(), write, sentAt);
  openAppliedWrites(db, sentAt + 3 * hour);

  expect(() => applyOnce(db, call(), write, sentAt + 3 * hour)).toThrow('too old');

  expect(applied).toBe(1);
});

test('a write kept through a reload is applied up to 30 days after it was sent', () => {
  expect(() => applyOnce(db, call(true), write, sentAt + 30 * day + 1)).toThrow('too old');

  applyOnce(db, call(true), write, sentAt + 30 * day);

  expect(applied).toBe(1);
});

test('a write kept through a reload that had been applied is not applied again, however long after', () => {
  applyOnce(db, call(), write, sentAt + hour);

  for (const later of [3 * hour, 30 * day]) {
    openAppliedWrites(db, sentAt + later);
    applyOnce(db, call(true), write, sentAt + later);
  }

  expect(applied).toBe(1);
});
