import { isStoreReviewer, reviewStreak } from '@memorylab/core';
import Sqlite from 'better-sqlite3';
import { and, eq, inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { createHash } from 'node:crypto';

import {
  allNotes,
  connections,
  decks,
  documentsToPush,
  notesDueToday,
  openDatabase,
  pages,
  reviewDates,
  reviews,
  syncContent,
  type Database,
  type Request,
} from '../src';
import * as schema from '../src/schema';
import { fillLibrary } from './fillLibrary';
import type { Library } from './library';

export type Settings = {
  contentApiUrl: string;
  firebaseAuthUrl: string;
  firebaseApiKey: string;
  /** The app's own setting: the SHA-256 of each review account's address. */
  storeReviewers: string;
  email: string;
  password: string;
  library: Library;
};

const { content } = schema;

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

const sha256 = async (text: string) => createHash('sha256').update(text).digest('hex');

const emptyDatabase = (): Database => openDatabase(drizzle(new Sqlite(':memory:'), { schema }));

async function signIn({ email, password, ...settings }: Settings, fetch: Fetch) {
  async function post(url: string, body: unknown) {
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const reply = await response.json().catch(() => undefined);
    if (!response.ok) throw new Error(`Sign-in failed with ${response.status}: ${reply?.error?.message ?? reply?.error ?? 'no reason given'}`);
    return reply;
  }
  const key = encodeURIComponent(settings.firebaseApiKey);
  const credentials = { email, password, returnSecureToken: true };
  const { idToken } = await post(`${settings.firebaseAuthUrl}/accounts:signInWithPassword?key=${key}`, credentials);
  const { user } = await post(`${settings.contentApiUrl}/authenticate`, { firebaseToken: idToken });
  return { idToken: idToken as string, user: user as { id: string; email: string } };
}

/** The ids of everything a person writes or makes, archived or not. */
const written = (db: Database, userId: string): string[] =>
  db
    .select({ id: content.id })
    .from(content)
    .where(and(eq(content.userId, userId), eq(content.deleted, false), inArray(content.contentType, ['note', 'deck', 'topic', 'page'])))
    .all()
    .map((row) => row.id);

/** Fills a store reviewer's account as of now, or brings a filled one up to date, and says what it then holds. */
export async function fillAccount(settings: Settings, fetch: Fetch = globalThis.fetch) {
  const { library, storeReviewers } = settings;
  const refuseUnmarked = async (address: string) => {
    if (!(await isStoreReviewer(address, storeReviewers, sha256))) throw new Error(`${address} isn't marked as a review account`);
  };
  await refuseUnmarked(settings.email);
  const { idToken, user } = await signIn(settings, fetch);
  await refuseUnmarked(user.email);

  const request: Request = (path, init) => {
    const headers = new Headers(init.headers);
    headers.set('X-USER-AUTH', idToken);
    return fetch(`${settings.contentApiUrl}${path}`, { ...init, headers });
  };
  const db = emptyDatabase();
  await syncContent(db, user.id, request);

  const ours = new Set([...library.notes, ...library.decks, ...library.topics, ...library.pages].map(({ id }) => id));
  const held = written(db, user.id);
  if (held.length > 0 && !held.some((id) => ours.has(id))) throw new Error(`${user.email} holds notes this tool didn't make`);

  fillLibrary(db, user.id, library, new Date());
  const saved = documentsToPush(db, user.id).length;
  await syncContent(db, user.id, request);
  const unsent = documentsToPush(db, user.id).length;
  if (unsent > 0) throw new Error(`The content API didn't take ${unsent} of ${saved} documents. Run this again`);

  // Read back as the reviewer's phone will get it.
  const phone = emptyDatabase();
  await syncContent(phone, user.id, request);
  return {
    saved,
    notes: allNotes(phone, user.id).length,
    decks: decks(phone, user.id).length,
    pages: pages(phone, user.id).length,
    connections: connections(phone, user.id).filter((each) => each.state === 'applied').length,
    due: notesDueToday(phone, user.id).length,
    reviews: reviews(phone, user.id).length,
    streak: reviewStreak(reviewDates(phone, user.id), new Date()),
    notOurs: written(phone, user.id).filter((id) => !ours.has(id)).length,
  };
}
