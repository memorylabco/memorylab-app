import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';

import { isStoreReviewer } from './storeReviewers';

const sha256 = async (text: string) => createHash('sha256').update(text).digest('hex');
const hashOf = (address: string) => createHash('sha256').update(address).digest('hex');
const setting = `${hashOf('review@example.com')}, ${hashOf('spare@example.com').toUpperCase()}`;

test.each(['review@example.com', 'spare@example.com', ' Review@Example.COM '])("%j is a store reviewer's address", async (address) => {
  expect(await isStoreReviewer(address, setting, sha256)).toBe(true);
});

test.each(['ada@example.com', 'review@example.com.au', '', hashOf('review@example.com')])("%j isn't a store reviewer's address", async (address) => {
  expect(await isStoreReviewer(address, setting, sha256)).toBe(false);
});

test.each(['', ' ', ','])('a build given no addresses has no store reviewer: %j', async (none) => {
  expect(await isStoreReviewer('', none, sha256)).toBe(false);
  expect(await isStoreReviewer('review@example.com', none, sha256)).toBe(false);
});
