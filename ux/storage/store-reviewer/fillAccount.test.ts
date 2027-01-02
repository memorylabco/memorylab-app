import {
  localDate,
  notesFoundHard,
  reviewsPerDay,
  reviewStreak,
  revisionWeek,
  schedulingSettings,
  type ContentDocument,
} from '@memorylab/core';
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import {
  aiMode,
  allNotes,
  cardExercises,
  createNote,
  decks,
  deleteDocument,
  getDocument,
  listedConnections,
  noteProgress,
  notesDueToday,
  notesDueTodayByDeck,
  notesFromPage,
  onboardingCompleted,
  pages,
  removeConnection,
  reviewDates,
  reviews,
  saveConnection,
  saveRating,
  syncContent,
  updateDocument,
  type Database,
} from '../src';
import { contentServer, serverRequest, type ContentServer } from '../src/test/contentServer';
import { openDatabase } from '../src/test/nodeDatabase';
import { fillAccount } from './fillAccount';
import { fullLibrary, spareLibrary } from './library';

const account = { id: 'uid-reviewer', email: 'reviewer@example.com', password: 'correct horse battery' };
const hashOf = (address: string) => createHash('sha256').update(address).digest('hex');
const settings = {
  contentApiUrl: 'https://api.test/api',
  firebaseAuthUrl: 'https://firebase.test/v1',
  firebaseApiKey: 'key-1',
  storeReviewers: `${hashOf('spare@example.com')},${hashOf(account.email)}`,
};

const day = 86_400_000;
const start = new Date(2027, 0, 3, 11, 0);

let server: ContentServer;
let verified: boolean;
let requests: string[];
let opened = 0;

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

// Firebase's password sign-in and the content API, each answering only what the real one accepts.
const services = async (input: string, init: RequestInit = {}): Promise<Response> => {
  const url = new URL(input);
  requests.push(url.pathname);
  const body = JSON.parse(String(init.body));
  if (url.host === 'firebase.test') {
    if (url.pathname !== '/v1/accounts:signInWithPassword' || url.searchParams.get('key') !== settings.firebaseApiKey) return json(400, {});
    const known = body.email === account.email && body.password === account.password;
    return known ? json(200, { idToken: 'id-1' }) : json(400, { error: { message: 'INVALID_LOGIN_CREDENTIALS' } });
  }
  if (url.pathname === '/api/authenticate') {
    if (body.firebaseToken !== 'id-1' || !verified) return json(401, { error: 'Please verify your email address before signing in.' });
    return json(200, { user: { id: account.id, email: account.email } });
  }
  if (new Headers(init.headers).get('X-USER-AUTH') !== 'id-1') return json(401, {});
  return serverRequest(() => server)(url.pathname.replace('/api', ''), init);
};

const fill = (library = fullLibrary, credentials: { email: string; password: string } = account) =>
  fillAccount({ ...settings, email: credentials.email, password: credentials.password, library }, services);

/** What a phone that signs in to the account now holds. */
async function phone(): Promise<Database> {
  const db = openDatabase(`reviewer-${++opened}.db`);
  await sync(db);
  return db;
}

const sync = (db: Database) => syncContent(db, account.id, serverRequest(() => server));

const later = (days: number) => vi.setSystemTime(new Date(start.getFullYear(), start.getMonth(), start.getDate() + days, 11, 0));

const streak = (db: Database) => reviewStreak(reviewDates(db, account.id), new Date());
const due = (db: Database) => notesDueToday(db, account.id).length;
const pushed = () => server.pushes.flat().length;

beforeEach(() => {
  vi.useFakeTimers({ now: start, toFake: ['Date'] });
  server = contentServer(account.id);
  verified = true;
  requests = [];
});

afterEach(() => {
  vi.useRealTimers();
});

describe('a filled account', () => {
  let db: Database;

  beforeEach(async () => {
    await fill();
    db = await phone();
  });

  test('opens on Home, and asks before AI files a note', () => {
    expect(onboardingCompleted(db, account.id)).toBe(true);
    expect(aiMode(db, account.id)).toBe('copilot');
  });

  test('has at least 40 notes due, some in every deck', () => {
    expect(due(db)).toBeGreaterThanOrEqual(40);
    const withDue = notesDueTodayByDeck(db, account.id).map((each) => each.deckId);
    expect(new Set(withDue)).toEqual(new Set(decks(db, account.id).map((deck) => deck.id)));
  });

  test('has revision behind it: a streak, this week and notes found hard', () => {
    const progress = revisionWeek(reviews(db, account.id), noteProgress(db, account.id), new Date());
    expect(streak(db)).toBeGreaterThanOrEqual(30);
    expect(progress.revised).toBeGreaterThan(0);
    expect(notesFoundHard(reviews(db, account.id), 3).length).toBeGreaterThanOrEqual(2);
  });

  test('asks its due notes in every way the app can', () => {
    const ids = notesDueToday(db, account.id).map((note) => note.id);
    const kinds = new Set(cardExercises(db, account.id, ids).map((card) => card.exercise.kind));
    expect(kinds).toEqual(new Set(['flashcard', 'cloze', 'recall', 'explain', 'relate']));
  });

  test('has connected notes, and a page with notes drafted from it', () => {
    expect(listedConnections(db, account.id, 'spaced-repetition').length).toBeGreaterThanOrEqual(2);
    expect(pages(db, account.id).some((page) => notesFromPage(db, account.id, page.id).length > 0)).toBe(true);
  });

  test('left alone for two months, still has notes due, with more each fortnight', () => {
    const counts = [0, 14, 28, 42, 56].map((days) => {
      later(days);
      return due(db);
    });
    for (let i = 1; i < counts.length; i++) expect(counts[i]!).toBeGreaterThan(counts[i - 1]!);
  });
});

test('filled early in the morning, has no revision dated after now', async () => {
  vi.setSystemTime(new Date(2027, 0, 3, 6, 0));
  await fill();
  const db = await phone();
  expect(reviewDates(db, account.id)).toContain('2027-01-03');
  expect(reviews(db, account.id).filter((review) => Date.parse(review.reviewedAt) > Date.now())).toEqual([]);
});

describe('filled again', () => {
  beforeEach(async () => {
    await fill();
  });

  test('the same day, changes nothing', async () => {
    const before = pushed();
    await fill();
    expect(pushed()).toBe(before);
  });

  test.each([1, 9, 40, 200])('%i days later, has notes due and a streak again', async (days) => {
    later(days);
    await fill();
    const db = await phone();
    expect(due(db)).toBeGreaterThanOrEqual(40);
    expect(streak(db)).toBeGreaterThanOrEqual(30);
  });

  test('every day for a week, revises no more notes a day than at first', async () => {
    const busiest = async () => Math.max(...reviewsPerDay(reviews(await phone(), account.id)).values());
    const atFirst = await busiest();
    for (let days = 1; days <= 7; days++) {
      later(days);
      await fill();
    }
    expect(await busiest()).toBe(atFirst);
  });

  test('makes up the notes a reviewer has revised, and keeps their ratings', async () => {
    const db = await phone();
    const revised = notesDueToday(db, account.id).slice(0, 15);
    for (const note of revised) saveRating(db, account.id, note.id, 'Hard', { kind: 'recall' }, schedulingSettings());
    await sync(db);
    expect(due(db)).toBeLessThan(40);

    await fill();

    const next = await phone();
    expect(due(next)).toBeGreaterThanOrEqual(40);
    const today = reviews(next, account.id).filter((review) => review.date === localDate(new Date()));
    expect(today.filter((review) => revised.some((note) => note.id === review.noteId && review.rating === 'Hard'))).toHaveLength(15);
  });

  test('puts back what a reviewer deleted or changed, and leaves what they wrote', async () => {
    const db = await phone();
    const [connected] = listedConnections(db, account.id, 'osmosis');
    deleteDocument(db, account.id, 'mitosis');
    deleteDocument(db, account.id, 'deck-rome');
    updateDocument(db, account.id, 'atp', { title: 'asdf', isArchived: true });
    removeConnection(db, account.id, connected!.id);
    createNote(db, account.id, 'theirs', { title: 'A reviewer wrote this', content: '' });
    await sync(db);

    await fill();

    const next = await phone();
    const title = (id: string) => (getDocument(next, account.id, id) as ContentDocument | undefined)?.title;
    expect([title('mitosis'), title('deck-rome'), title('atp')]).toEqual(['Mitosis', 'Ancient Rome', 'ATP']);
    expect(allNotes(next, account.id).map((note) => note.id)).toEqual(expect.arrayContaining(['atp', 'theirs']));
    expect(listedConnections(next, account.id, 'osmosis').map((each) => each.id)).toContain(connected!.id);
  });
});

test('filled again, puts back what a connection said once a reviewer has removed it and connected the pair anew', async () => {
  await fill();
  const db = await phone();
  const ours = listedConnections(db, account.id, 'testing-effect').find((each) => each.noteId === 'spaced-repetition')!;
  removeConnection(db, account.id, ours.id);
  saveConnection(db, account.id, { fromNoteId: 'spaced-repetition', toNoteId: 'testing-effect' });
  await sync(db);

  await fill();

  const { fromNoteId, toNoteId, relation, reason, fromQuestion, toQuestion } = ours;
  expect(getDocument(await phone(), account.id, ours.id)).toMatchObject({ fromNoteId, toNoteId, relation, reason, fromQuestion, toQuestion, state: 'applied' });
});

test('the spare account has a few notes, and setup finished', async () => {
  await fill(spareLibrary);
  const db = await phone();
  expect(allNotes(db, account.id)).toHaveLength(3);
  expect(due(db)).toBe(3);
  expect(onboardingCompleted(db, account.id)).toBe(true);
});

test("what a reviewer archived of their own is counted as theirs", async () => {
  await fill();
  server.save({ id: 'their-deck', contentType: 'deck', title: 'Theirs', isArchived: true });
  expect(await fill()).toMatchObject({ notOurs: 1 });
});

describe('refuses', () => {
  test("an address that isn't a review account's, before sending its password anywhere", async () => {
    await expect(fill(fullLibrary, { email: 'ada@example.com', password: 'hers' })).rejects.toThrow(/isn't marked as a review account/);
    expect(requests).toEqual([]);
  });

  test.each([
    ['a note', { contentType: 'note' }],
    ['a topic', { contentType: 'topic' }],
    ['an archived note', { contentType: 'note', isArchived: true }],
    ['an archived deck', { contentType: 'deck', isArchived: true }],
    ['an archived page', { contentType: 'page', isArchived: true }],
  ])("an account that holds only %s of somebody's own, and writes nothing to it", async (_, fields) => {
    server.save({ id: 'theirs', title: 'Written by a person', ...fields });
    await expect(fill(spareLibrary)).rejects.toThrow(/holds notes this tool didn't make/);
    expect(pushed()).toBe(0);
  });

  test('a wrong password, and an address not yet verified, saying which', async () => {
    await expect(fill(fullLibrary, { ...account, password: 'wrong' })).rejects.toThrow(/INVALID_LOGIN_CREDENTIALS/);
    verified = false;
    await expect(fill()).rejects.toThrow(/verify your email/);
  });
});
