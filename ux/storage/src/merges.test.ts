import { connectionId, reviewDocument, untouchedDraft } from '@memorylab/core';
import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { connections, listedConnections, noteConnections, removeConnection, saveConnection } from './connections';
import {
  archiveNote,
  createDocument,
  deleteDocument,
  documentsToPush,
  getDocument,
  reviews,
  updateDocument,
} from './content';
import type { Database } from './database';
import { keepDraft } from './draftedCards';
import { keepBothNotes, mergeNotes, mergeOffer, noteMergedInto } from './merges';
import { contentServer, network, serverRequest, type ContentServer } from './test/contentServer';
import { openDatabase } from './test/nodeDatabase';
import { syncContent } from './sync';

const alice = 'alice';

let db: Database;
let opened = 0;

const at = (minute: number) => new Date(Date.parse('2026-03-01T09:00:00.000Z') + minute * 60_000);

beforeEach(() => {
  vi.useFakeTimers({ now: at(0), shouldAdvanceTime: true });
  db = openDatabase(`merges-${++opened}.db`);
});

afterEach(() => {
  vi.useRealTimers();
});

function seedNote(id: string, fields: Record<string, unknown> = {}) {
  return createDocument(db, { id, userId: alice, contentType: 'note', title: id, content: '', tags: [], ...fields });
}

const older = {
  title: 'Spaced repetition',
  content: 'Reviews spread out over time.',
  tags: ['memory', 'study'],
  topicId: 'deck-1',
  referenceId: 'book-1',
  flashcard: { front: 'What is spaced repetition?', back: 'Reviews spread out over time.' },
  reviewData: { nextReviewDate: '2026-03-04T00:00:00.000Z', stability: 3 },
};

const newer = {
  title: 'Spacing effect',
  content: 'Spreading reviews out beats cramming.',
  tags: ['study', 'learning'],
  topicId: 'deck-2',
  referenceId: 'article-2',
  cloze: { title: '', text: '{{Spreading}} reviews out beats cramming.' },
  reviewData: { nextReviewDate: '2026-03-02T00:00:00.000Z', stability: 1 },
};

const offer = {
  fromNoteId: 'newer',
  toNoteId: 'older',
  relation: 'sameIdea',
  reason: 'Both say spreading reviews out helps memory.',
  fromQuestion: 'What effect does spaced repetition rely on?',
  toQuestion: 'What technique uses the spacing effect?',
  madeBy: 'ai',
  model: 'gpt-5-mini',
  confidence: 0.95,
  state: 'toMerge',
} as const;

const offerId = connectionId('newer', 'older');

function seedPair() {
  seedNote('older', older);
  seedNote('newer', newer);
  saveConnection(db, alice, offer);
}

const stored = (id: string) => getDocument(db, alice, id);

test('a note that repeats an older note offers to merge into it, showing the older note as the merge leaves it', () => {
  seedPair();

  expect(mergeOffer(db, alice, 'newer')).toEqual({
    connection: expect.objectContaining({ ...offer, id: offerId }),
    kept: expect.objectContaining({ id: 'older', ...older }),
    merged: expect.objectContaining({ id: 'newer', ...newer }),
    result: expect.objectContaining({
      id: 'older',
      title: 'Spaced repetition',
      content: 'Reviews spread out over time.\n\nSpacing effect\n\nSpreading reviews out beats cramming.',
      tags: ['memory', 'study', 'learning'],
      flashcard: older.flashcard,
      cloze: newer.cloze,
    }),
  });
});

test('only the newer note offers the merge, and only while the offer stands', () => {
  seedPair();
  expect(mergeOffer(db, alice, 'older')).toBeUndefined();

  saveConnection(db, alice, { ...offer, state: 'applied' });
  expect(mergeOffer(db, alice, 'newer')).toBeUndefined();
});

test('a note offers nothing without a merge offer, even when connected as the same idea', () => {
  seedPair();
  seedNote('other');
  saveConnection(db, alice, { ...offer, state: 'applied' });
  saveConnection(db, alice, { ...offer, toNoteId: 'other', state: 'toCheck' });

  expect(mergeOffer(db, alice, 'newer')).toBeUndefined();
  expect(mergeOffer(db, alice, 'other')).toBeUndefined();
});

test.each([
  ['the older note is archived', () => archiveNote(db, alice, 'older')],
  ['the older note is deleted', () => deleteDocument(db, alice, 'older')],
  ['the newer note is archived', () => archiveNote(db, alice, 'newer')],
  ['the newer note is deleted', () => deleteDocument(db, alice, 'newer')],
])('no merge is offered when %s', (_, change) => {
  seedPair();
  change();

  expect(mergeOffer(db, alice, 'newer')).toBeUndefined();
});

test('no merge is offered into a note not on this device', () => {
  seedNote('newer', newer);
  saveConnection(db, alice, offer);

  expect(mergeOffer(db, alice, 'newer')).toBeUndefined();
});

test('merging keeps the older note with the newer note’s title and text added below it, both notes’ tags and the card it lacks, and deletes the newer note', () => {
  seedPair();
  vi.setSystemTime(at(5));

  const kept = mergeNotes(db, alice, offerId);

  const expected = {
    ...older,
    id: 'older',
    content: 'Reviews spread out over time.\n\nSpacing effect\n\nSpreading reviews out beats cramming.',
    tags: ['memory', 'study', 'learning'],
    cloze: newer.cloze,
  };
  expect(kept).toMatchObject(expected);
  expect(stored('older')).toMatchObject(expected);
  expect(stored('newer')).toBeUndefined();
  expect(stored(offerId)).toBeUndefined();
  expect(documentsToPush(db, alice).map((doc) => [doc.id, doc._deleted])).toEqual(
    expect.arrayContaining([
      ['older', false],
      ['newer', true],
      [offerId, true],
    ]),
  );
});

test('merging keeps the older note’s reviews and deletes the newer note’s', () => {
  seedPair();
  const time = new Date('2026-02-20T10:00:00.000Z');
  createDocument(db, reviewDocument(alice, 'older', 'Easy', time, { kind: 'recall' }));
  createDocument(db, reviewDocument(alice, 'newer', 'Hard', time, { kind: 'recall' }));

  mergeNotes(db, alice, offerId);

  expect(reviews(db, alice).map((review) => review.noteId)).toEqual(['older']);
});

test('merging moves each of the newer note’s connections to the older note, with every field and its direction', () => {
  seedPair();
  for (const id of ['cramming', 'forgetting-curve', 'leitner']) seedNote(id);
  const fromNewer = {
    fromNoteId: 'newer',
    toNoteId: 'cramming',
    relation: 'contrastsWith',
    reason: 'Cramming packs reviews together.',
    fromQuestion: 'What contrasts with cramming?',
    toQuestion: 'What contrasts with the spacing effect?',
    madeBy: 'ai',
    model: 'gpt-5-mini',
    confidence: 0.8,
    state: 'toCheck',
  } as const;
  saveConnection(db, alice, fromNewer);
  saveConnection(db, alice, { fromNoteId: 'forgetting-curve', toNoteId: 'newer', relation: 'causes' });
  removeConnection(db, alice, saveConnection(db, alice, { fromNoteId: 'newer', toNoteId: 'leitner', madeBy: 'ai' }).id);

  mergeNotes(db, alice, offerId);

  expect(connections(db, alice)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ ...fromNewer, id: connectionId('older', 'cramming'), fromNoteId: 'older' }),
      expect.objectContaining({ fromNoteId: 'forgetting-curve', toNoteId: 'older', relation: 'causes', madeBy: 'person', state: 'applied' }),
      expect.objectContaining({ fromNoteId: 'older', toNoteId: 'leitner', madeBy: 'ai', state: 'removed' }),
    ]),
  );
  expect(connections(db, alice)).toHaveLength(3);
  expect(noteConnections(db, alice, 'newer')).toEqual([]);
});

test('a note both notes connect to keeps one connection to the older note: its own, unless the moved one is a person’s and its own the AI’s', () => {
  seedPair();
  for (const id of ['cramming', 'leitner', 'retrieval']) seedNote(id);
  saveConnection(db, alice, { fromNoteId: 'older', toNoteId: 'cramming', relation: 'contrastsWith', madeBy: 'ai', state: 'toCheck' });
  saveConnection(db, alice, { fromNoteId: 'newer', toNoteId: 'cramming', relation: 'causes' });
  saveConnection(db, alice, { fromNoteId: 'older', toNoteId: 'leitner', relation: 'partOf' });
  saveConnection(db, alice, { fromNoteId: 'leitner', toNoteId: 'newer', relation: 'exampleOf', madeBy: 'ai' });
  saveConnection(db, alice, { fromNoteId: 'retrieval', toNoteId: 'older', relation: 'causes', madeBy: 'ai' });
  saveConnection(db, alice, { fromNoteId: 'newer', toNoteId: 'retrieval', relation: 'contrastsWith', madeBy: 'ai' });

  mergeNotes(db, alice, offerId);

  const pair = (other: string) => connections(db, alice).filter((each) => [each.fromNoteId, each.toNoteId].includes(other));
  expect(pair('cramming')).toEqual([expect.objectContaining({ fromNoteId: 'older', relation: 'causes', madeBy: 'person' })]);
  expect(pair('leitner')).toEqual([expect.objectContaining({ fromNoteId: 'older', relation: 'partOf', madeBy: 'person' })]);
  expect(pair('retrieval')).toEqual([expect.objectContaining({ fromNoteId: 'retrieval', relation: 'causes', madeBy: 'ai' })]);
  expect(listedConnections(db, alice, 'older').map((each) => each.noteId).sort()).toEqual(['cramming', 'leitner', 'retrieval']);
});

test('merging points every link to the newer note at the older note, in archived notes too', () => {
  seedPair();
  seedNote('reader', { content: 'See [[newer|the spacing effect]] and [[newer|it again]].' });
  seedNote('shelved', { content: 'Old [[newer|Spacing effect]] note.', isArchived: true });
  seedNote('unrelated', { content: 'About [[older|Spaced repetition]].' });
  vi.setSystemTime(at(5));

  mergeNotes(db, alice, offerId);

  expect(stored('reader')?.content).toBe('See [[older|the spacing effect]] and [[older|it again]].');
  expect(stored('shelved')?.content).toBe('Old [[older|Spacing effect]] note.');
  expect(stored('unrelated')?.content).toBe('About [[older|Spaced repetition]].');
  expect(stored('unrelated')?.updatedAt).toBe(at(0).getTime());
});

test('merging points a link in a table to the newer note at the older note, and leaves it a link in a table', () => {
  seedPair();
  seedNote('reader', { content: '| See |\n| --- |\n| [[newer\\|the spacing effect]] |' });

  mergeNotes(db, alice, offerId);

  expect(stored('reader')?.content).toBe('| See |\n| --- |\n| [[older\\|the spacing effect]] |');
});

test('merging points a link to the newer note at the older note after brackets that open no link', () => {
  seedPair();
  seedNote('reader', { content: 'Type [[ to start a link.\n\nSee [[newer|Rome]].\n\n| Key | See |\n| --- | --- |\n| [[ | [[newer\\|Rome]] |' });

  mergeNotes(db, alice, offerId);

  expect(stored('reader')?.content).toBe('Type [[ to start a link.\n\nSee [[older|Rome]].\n\n| Key | See |\n| --- | --- |\n| [[ | [[older\\|Rome]] |');
});

test.each([
  ['the offer was declined', () => keepBothNotes(db, alice, offerId)],
  ['the older note is deleted', () => deleteDocument(db, alice, 'older')],
  ['the newer note is deleted', () => deleteDocument(db, alice, 'newer')],
  ['the older note is archived', () => archiveNote(db, alice, 'older')],
])('merging fails and changes nothing when %s', (_, change) => {
  seedPair();
  change();
  const before = documentsToPush(db, alice);

  expect(() => mergeNotes(db, alice, offerId)).toThrow();
  expect(documentsToPush(db, alice)).toEqual(before);
});

test('merging the result shown fails and changes nothing once either note has changed it', () => {
  seedPair();
  const { result } = mergeOffer(db, alice, 'newer')!;
  updateDocument(db, alice, 'older', { cloze: { title: '', text: 'Reviews are {{spread}} out.' } });
  const before = documentsToPush(db, alice);

  expect(() => mergeNotes(db, alice, offerId, result)).toThrow();
  expect(documentsToPush(db, alice)).toEqual(before);

  expect(mergeNotes(db, alice, offerId, mergeOffer(db, alice, 'newer')!.result)).toMatchObject({ id: 'older' });
  expect(stored('newer')).toBeUndefined();
});

test('a merge that fails part-way leaves both notes, their connections and links as they were', () => {
  seedPair();
  seedNote('cramming');
  seedNote('reader', { content: 'See [[newer|the spacing effect]].' });
  saveConnection(db, alice, { fromNoteId: 'newer', toNoteId: 'cramming', relation: 'contrastsWith' });
  const before = documentsToPush(db, alice);
  db.run(sql`create trigger no_space before update on content when new.id = 'newer' and new.deleted = 1
    begin select raise(abort, 'database or disk is full'); end`);

  expect(() => mergeNotes(db, alice, offerId)).toThrow('database or disk is full');
  expect(documentsToPush(db, alice)).toEqual(before);
});

test('a merged note leads to the note it was merged into, through later merges, and no other note leads anywhere', () => {
  seedPair();
  seedNote('oldest', { title: 'Spacing' });
  seedNote('deleted');
  deleteDocument(db, alice, 'deleted');
  mergeNotes(db, alice, offerId);
  saveConnection(db, alice, { ...offer, fromNoteId: 'older', toNoteId: 'oldest' });
  mergeNotes(db, alice, connectionId('older', 'oldest'));

  expect(noteMergedInto(db, alice, 'newer')).toBe('oldest');
  expect(noteMergedInto(db, alice, 'older')).toBe('oldest');
  expect(noteMergedInto(db, alice, 'oldest')).toBeUndefined();
  expect(noteMergedInto(db, alice, 'deleted')).toBeUndefined();
  expect(noteMergedInto(db, alice, 'missing')).toBeUndefined();
});

test('keeping both notes connects them as the same idea and stops offering the merge', () => {
  seedPair();

  const kept = keepBothNotes(db, alice, offerId);

  expect(kept).toMatchObject({ ...offer, state: 'applied' });
  expect(listedConnections(db, alice, 'newer')).toEqual([
    expect.objectContaining({ noteId: 'older', title: 'Spaced repetition', relation: 'sameIdea', state: 'applied' }),
  ]);
  expect(mergeOffer(db, alice, 'newer')).toBeUndefined();
  expect(stored('newer')).toMatchObject(newer);
});

test('keeping both notes fails and changes nothing once the offer is gone', () => {
  seedPair();
  removeConnection(db, alice, offerId);

  expect(() => keepBothNotes(db, alice, offerId)).toThrow();
  expect(stored(offerId)).toMatchObject({ state: 'removed' });
});
describe('a merge on one device while another edits offline', () => {
  let server: ContentServer;
  const request = serverRequest(() => server);
  const sync = (device: Database) => syncContent(device, alice, request);
  const note = (device: Database, id: string) => getDocument(device, alice, id);

  const mergedText = 'Reviews spread out over time.\n\nSpacing effect\n\nSpreading reviews out beats cramming.';

  async function bothHold() {
    server = contentServer(alice);
    network.offline = false;
    network.held = undefined;
    server.save({ id: 'older', ...older });
    server.save({ id: 'newer', ...newer });
    server.save({ id: offerId, contentType: 'connection', ...offer });
    const phone = openDatabase(`merges-${++opened}.db`);
    const laptop = openDatabase(`merges-${++opened}.db`);
    await sync(phone);
    await sync(laptop);
    return { phone, laptop };
  }

  async function settle(...devices: Database[]) {
    for (const device of devices) await sync(device);
    for (const device of devices) expect(documentsToPush(device, alice)).toEqual([]);
  }

  test('reaches the other device whole', async () => {
    const { phone, laptop } = await bothHold();
    server.save({ id: 'reader', content: 'See [[newer|the spacing effect]].' });
    server.save({ id: 'cramming' });
    server.save({ id: connectionId('newer', 'cramming'), contentType: 'connection', ...offer, toNoteId: 'cramming', state: 'applied' });
    await sync(phone);
    await sync(laptop);
    vi.setSystemTime(at(1));
    mergeNotes(phone, alice, offerId);

    await settle(phone, laptop);

    expect(note(laptop, 'older')).toMatchObject({ content: mergedText, tags: ['memory', 'study', 'learning'] });
    expect(note(laptop, 'newer')).toBeUndefined();
    expect(note(laptop, 'reader')?.content).toBe('See [[older|the spacing effect]].');
    expect(connections(laptop, alice)).toEqual([expect.objectContaining({ fromNoteId: 'older', toNoteId: 'cramming' })]);
    expect(server.get('newer')).toMatchObject({ _deleted: true });
  });

  test.each([
    ['the merge reaches the server first', (phone: Database, laptop: Database) => [phone, laptop, phone]],
    ['the edit reaches the server first', (phone: Database, laptop: Database) => [laptop, phone, laptop]],
  ])('an edit to the newer note’s text made before the merge brings the note back, when %s', async (_, order) => {
    const { phone, laptop } = await bothHold();
    vi.setSystemTime(at(1));
    updateDocument(laptop, alice, 'newer', { content: 'Spreading reviews out beats cramming, by a lot.' });
    vi.setSystemTime(at(2));
    mergeNotes(phone, alice, offerId);

    await settle(...order(phone, laptop));

    for (const device of [phone, laptop]) {
      expect(note(device, 'newer')).toMatchObject({ content: 'Spreading reviews out beats cramming, by a lot.' });
      expect(note(device, 'older')).toMatchObject({ content: mergedText });
    }
  });

  test.each([
    ['before', 1, 2],
    ['after', 2, 1],
  ])('an edit to only the newer note’s tags made %s the merge gives way to it', async (_, edited, merged) => {
    const { phone, laptop } = await bothHold();
    vi.setSystemTime(at(edited));
    updateDocument(laptop, alice, 'newer', { tags: ['study', 'learning', 'exam'] });
    vi.setSystemTime(at(merged));
    mergeNotes(phone, alice, offerId);

    await settle(phone, laptop, phone);

    expect(note(phone, 'newer')).toBeUndefined();
    expect(note(laptop, 'newer')).toBeUndefined();
  });

  test('writing in another note made before the merge is kept over the merge pointing its links at the older note', async () => {
    const { phone, laptop } = await bothHold();
    server.save({ id: 'reader', content: 'See [[newer|two]].' });
    await sync(phone);
    await sync(laptop);
    vi.setSystemTime(at(1));
    updateDocument(laptop, alice, 'reader', { content: 'New writing. See [[newer|two]].' });
    vi.setSystemTime(at(2));
    mergeNotes(phone, alice, offerId);

    await settle(phone, laptop, phone);

    expect(note(phone, 'reader')?.content).toBe('New writing. See [[newer|two]].');
    expect(note(laptop, 'reader')?.content).toBe('New writing. See [[newer|two]].');
  });

  test('an edit to only the newer note’s card made before the merge brings the note back', async () => {
    const { phone, laptop } = await bothHold();
    vi.setSystemTime(at(1));
    updateDocument(laptop, alice, 'newer', { cloze: { title: '', text: 'Spreading reviews out beats {{cramming}}.' } });
    vi.setSystemTime(at(2));
    mergeNotes(phone, alice, offerId);

    await settle(phone, laptop, phone);

    for (const device of [phone, laptop]) {
      expect(note(device, 'newer')).toMatchObject({ cloze: { text: 'Spreading reviews out beats {{cramming}}.' } });
    }
  });

  test.each([
    ['the merge reaches the server first', (phone: Database, laptop: Database) => [phone, laptop, phone]],
    ['the edit reaches the server first', (phone: Database, laptop: Database) => [laptop, phone, laptop]],
  ])('an edit to the older note made after the merge keeps the merged text, when %s', async (_, order) => {
    const { phone, laptop } = await bothHold();
    vi.setSystemTime(at(1));
    mergeNotes(phone, alice, offerId);
    vi.setSystemTime(at(2));
    updateDocument(laptop, alice, 'older', { title: 'Spacing', content: 'Reviews spread out.', tags: ['memory', 'exam'] });

    await settle(...order(phone, laptop));

    for (const device of [phone, laptop]) {
      expect(note(device, 'older')).toMatchObject({
        title: 'Spacing',
        content: 'Reviews spread out.\n\nSpacing effect\n\nSpreading reviews out beats cramming.',
        tags: ['memory', 'exam', 'study', 'learning'],
      });
      expect(note(device, 'newer')).toBeUndefined();
    }
  });

  test('an edit to the older note made before the merge gives way to it, as any earlier edit does', async () => {
    const { phone, laptop } = await bothHold();
    vi.setSystemTime(at(1));
    updateDocument(laptop, alice, 'older', { content: 'Reviews spread out.' });
    vi.setSystemTime(at(2));
    mergeNotes(phone, alice, offerId);

    await settle(phone, laptop, phone);

    expect(note(phone, 'older')).toMatchObject({ content: mergedText });
    expect(note(laptop, 'older')).toMatchObject({ content: mergedText });
  });

  test('an edit to the older note made after the merge keeps the newer note’s text as it was merged', async () => {
    const { phone, laptop } = await bothHold();
    vi.setSystemTime(at(1));
    updateDocument(phone, alice, 'newer', { content: 'Spreading reviews out beats cramming, by a lot.' });
    mergeNotes(phone, alice, offerId);
    vi.setSystemTime(at(2));
    updateDocument(laptop, alice, 'older', { content: 'Reviews spread out.' });

    await settle(phone, laptop, phone);

    for (const device of [phone, laptop]) {
      expect(note(device, 'older')).toMatchObject({
        content: 'Reviews spread out.\n\nSpacing effect\n\nSpreading reviews out beats cramming, by a lot.',
      });
    }
  });

  test.each([
    ['the edited merge reaches the server first', (phone: Database, laptop: Database) => [phone, laptop, phone]],
    ['the other merge reaches the server first', (phone: Database, laptop: Database) => [laptop, phone, laptop]],
  ])('the same merge on both devices keeps the newer note’s text as each merged it, when %s', async (_, order) => {
    const { phone, laptop } = await bothHold();
    vi.setSystemTime(at(1));
    updateDocument(phone, alice, 'newer', { content: 'Spreading reviews out beats cramming, by a lot.' });
    mergeNotes(phone, alice, offerId);
    vi.setSystemTime(at(2));
    mergeNotes(laptop, alice, offerId);

    await settle(...order(phone, laptop));

    for (const device of [phone, laptop]) {
      expect(note(device, 'older')?.content).toContain('Spreading reviews out beats cramming, by a lot.');
    }
  });

  test('the same merge on both devices, of the same text, adds it once', async () => {
    const { phone, laptop } = await bothHold();
    vi.setSystemTime(at(1));
    mergeNotes(phone, alice, offerId);
    vi.setSystemTime(at(2));
    mergeNotes(laptop, alice, offerId);

    await settle(phone, laptop, phone);

    expect(note(phone, 'older')).toMatchObject({ content: mergedText });
    expect(note(laptop, 'older')).toMatchObject({ content: mergedText });
  });

  test.each([
    ['the merge reaches the server first', (phone: Database, laptop: Database) => [phone, laptop, phone]],
    ['the deletion reaches the server first', (phone: Database, laptop: Database) => [laptop, phone, laptop]],
  ])('deleting the older note on a device that hadn’t seen the merge keeps it, merged, when %s', async (_, order) => {
    const { phone, laptop } = await bothHold();
    vi.setSystemTime(at(1));
    mergeNotes(phone, alice, offerId);
    vi.setSystemTime(at(2));
    deleteDocument(laptop, alice, 'older');

    await settle(...order(phone, laptop));

    expect(note(phone, 'older')).toMatchObject({ content: mergedText });
    expect(note(laptop, 'older')).toMatchObject({ content: mergedText });
  });

  describe('with cards the AI drafted', () => {
    const card = { front: 'What beats cramming?', back: 'Spreading reviews out', hint: '' };
    const drafted = { flashcard: card, draftedCard: { flashcard: card } };

    test('an edit to the older note made after the merge doesn’t get the newer note’s draft as text', async () => {
      const { phone, laptop } = await bothHold();
      server.save({ id: 'newer', ...drafted, cloze: undefined, updatedAt: 2000 });
      await sync(phone);
      await sync(laptop);
      vi.setSystemTime(at(1));
      mergeNotes(phone, alice, offerId);
      vi.setSystemTime(at(2));
      updateDocument(laptop, alice, 'older', { content: 'Reviews spread out.' });

      await settle(phone, laptop, phone);

      for (const device of [phone, laptop]) {
        expect(note(device, 'older')).toMatchObject({
          content: 'Reviews spread out.\n\nSpacing effect\n\nSpreading reviews out beats cramming.',
          flashcard: older.flashcard,
        });
      }
    });

    test('a draft an older note with no card took is still a draft once the note is edited elsewhere', async () => {
      const { phone, laptop } = await bothHold();
      server.save({ id: 'older', flashcard: undefined, updatedAt: 2000 });
      server.save({ id: 'newer', ...drafted, cloze: undefined, updatedAt: 2000 });
      await sync(phone);
      await sync(laptop);
      vi.setSystemTime(at(1));
      mergeNotes(phone, alice, offerId);
      vi.setSystemTime(at(2));
      updateDocument(laptop, alice, 'older', { content: 'Reviews spread out.' });

      await settle(phone, laptop, phone);

      for (const device of [phone, laptop]) expect(untouchedDraft(note(device, 'older')!)).toBe('flashcard');
    });

    test.each([
      ['the merge reaches the server first', (phone: Database, laptop: Database) => [phone, laptop, phone]],
      ['the draft reaches the server first', (phone: Database, laptop: Database) => [laptop, phone, laptop]],
    ])('a draft the newer note got on another device doesn’t bring it back, when %s', async (_, order) => {
      const { phone, laptop } = await bothHold();
      server.save({ id: 'newer', cloze: undefined, updatedAt: 2000 });
      await sync(phone);
      await sync(laptop);
      vi.setSystemTime(at(1));
      mergeNotes(phone, alice, offerId);
      vi.setSystemTime(at(2));
      keepDraft(laptop, alice, 'newer', { title: newer.title, content: newer.content }, { flashcard: card });

      await settle(...order(phone, laptop));

      for (const device of [phone, laptop]) expect(note(device, 'newer')).toBeUndefined();
    });
  });

  test('deleting the older note once the merge has reached the device deletes it', async () => {
    const { phone, laptop } = await bothHold();
    vi.setSystemTime(at(1));
    mergeNotes(phone, alice, offerId);
    await sync(phone);
    await sync(laptop);
    vi.setSystemTime(at(2));
    deleteDocument(laptop, alice, 'older');

    await settle(laptop, phone);

    expect(note(phone, 'older')).toBeUndefined();
    expect(note(laptop, 'older')).toBeUndefined();
  });

  test('an edit to the older note on a device that never held the newer note keeps the edit and the merged text', async () => {
    server = contentServer(alice);
    server.save({ id: 'older', ...older });
    const laptop = openDatabase(`merges-${++opened}.db`);
    await sync(laptop);
    server.save({ id: 'newer', ...newer });
    server.save({ id: offerId, contentType: 'connection', ...offer });
    const phone = openDatabase(`merges-${++opened}.db`);
    await sync(phone);
    vi.setSystemTime(at(1));
    mergeNotes(phone, alice, offerId);
    vi.setSystemTime(at(2));
    updateDocument(laptop, alice, 'older', { content: 'Reviews spread out.' });

    await settle(phone, laptop, phone);

    const both = 'Reviews spread out.\n\nSpacing effect\n\nSpreading reviews out beats cramming.';
    expect(note(phone, 'older')).toMatchObject({ content: both });
    expect(note(laptop, 'older')).toMatchObject({ content: both });
  });
});
