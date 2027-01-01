import { nothingSettled } from '@memorylab/core';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { changeAiMode } from './aiMode';
import { archiveNote, changeSettings, createNote, deleteDocument, editNote, getDocument, updateDocument } from './content';
import type { Database } from './database';
import { fileLeftNote } from './fileLeftNote';
import { removeTag, renameTag } from './tagList';
import { contentServer, network, serverRequest, type ContentServer } from './test/contentServer';
import { openDatabase } from './test/nodeDatabase';
import { syncContent } from './sync';

const alice = 'alice';

let server: ContentServer;
let db: Database;
let opened = 0;

const device = () => openDatabase(`removed-tags-${++opened}.db`);
const request = serverRequest(() => server);
const sync = (on: Database) => syncContent(on, alice, request);

beforeEach(() => {
  server = contentServer(alice);
  network.offline = false;
  db = device();
  changeAiMode(db, alice, 'autopilot');
});

afterEach(() => {
  vi.useRealTimers();
});

const note = (id: string, tags: string[], on = db) => createNote(on, alice, id, { title: id, content: `About ${id}.`, tags });

/** The tags Autopilot gives a new note that the AI names these for. */
function tagsGiven(suggested: { tags?: string[]; newTags?: string[] }, on = db) {
  const id = `later-${++opened}`;
  const { title, content } = note(id, [], on) as unknown as { title: string; content: string };
  fileLeftNote(on, alice, id, { title, content }, { deckId: null, tags: [], newTags: [], ...suggested }, { deckChosen: false, settled: nothingSettled });
  return getDocument(on, alice, id)?.tags;
}

test('a tag removed from every note is not made again for a later note, nor a near-copy of it', () => {
  note('n1', ['Krebs cycle']);
  note('n2', ['krebs cycle', 'spanish']);

  removeTag(db, alice, 'krebs cycle');

  expect(tagsGiven({ newTags: ['krebs cycle', 'atp'] })).toEqual(['atp']);
  expect(tagsGiven({ newTags: ['krebs-cycles', 'enzymes'] })).toEqual(['enzymes']);
});

test('a tag taken off the last note with it, in Edit note or the note’s details, is not made again', () => {
  note('n1', ['krebs cycle', 'atp']);

  editNote(db, alice, 'n1', { title: 'n1', content: '', tags: ['atp'] });
  updateDocument(db, alice, 'n1', { tags: [] });

  expect(tagsGiven({ newTags: ['krebs cycle', 'atp'] })).toEqual([]);
});

test('a tag’s old name is not made again once it is renamed', () => {
  note('n1', ['citric acid cycle']);

  renameTag(db, alice, 'citric acid cycle', 'krebs');

  expect(tagsGiven({ newTags: ['citric acid cycle', 'atp'] })).toEqual(['atp']);
});

test('a tag removed on one device is not made again on another once both sync, though its settings changed since', async () => {
  const other = device();
  note('n1', ['krebs cycle']);
  await sync(db);
  await sync(other);

  removeTag(db, alice, 'krebs cycle');
  changeSettings(other, alice, { revisionNotesCount: 5 });
  await sync(other);
  await sync(db);
  await sync(other);

  expect(tagsGiven({ newTags: ['krebs cycle', 'atp'] }, other)).toEqual(['atp']);
});

test('a tag taken off one note on each of two devices is not made again on either once both sync', async () => {
  const other = device();
  note('n1', ['krebs cycle']);
  note('n2', ['Krebs cycle']);
  await sync(db);
  await sync(other);

  updateDocument(db, alice, 'n1', { tags: [] });
  updateDocument(other, alice, 'n2', { tags: [] });
  for (const each of [db, other, db, other]) await sync(each);

  expect(tagsGiven({ newTags: ['krebs cycle', 'atp'] })).toEqual(['atp']);
  expect(tagsGiven({ newTags: ['krebs cycle', 'atp'] }, other)).toEqual(['atp']);
});

test.each([
  { off: 'n1', deleted: 'n2', pages: 'one page', pullBatchSize: 100 },
  { off: 'n2', deleted: 'n1', pages: 'one page', pullBatchSize: 100 },
  { off: 'n1', deleted: 'n2', pages: 'separate pages', pullBatchSize: 1 },
  { off: 'n2', deleted: 'n1', pages: 'separate pages', pullBatchSize: 1 },
])('a tag taken off $off on another device, whose last note, $deleted, was then deleted there, can be made again when they arrive in $pages', async ({ off, deleted, pullBatchSize }) => {
  const other = device();
  note('n1', ['krebs cycle']);
  note('n2', ['krebs cycle']);
  await sync(db);
  await sync(other);

  updateDocument(db, alice, off, { tags: [] });
  deleteDocument(db, alice, deleted);
  await sync(db);
  await syncContent(other, alice, request, { pullBatchSize });

  expect(tagsGiven({ newTags: ['krebs cycle'] }, other)).toEqual(['krebs cycle']);
});

test('a tag added as a later edit from another device arrives, which wins, can be made again', async () => {
  const other = device();
  note('n1', []);
  await sync(db);
  await sync(other);
  vi.useFakeTimers({ now: Date.now() + 60_000, toFake: ['Date'] });
  updateDocument(db, alice, 'n1', { title: 'Respiration' });
  await sync(db);
  vi.setSystemTime(Date.now() - 30_000);

  let added = false;
  await syncContent(other, alice, async (path, init) => {
    const reply = await request(path, init);
    if (!added) updateDocument(other, alice, 'n1', { tags: ['krebs cycle'] });
    added = true;
    return reply;
  });

  expect(getDocument(other, alice, 'n1')).toMatchObject({ title: 'Respiration', tags: [] });
  expect(tagsGiven({ newTags: ['krebs cycle'] }, other)).toEqual(['krebs cycle']);
});

test('a removed tag the person gives a note again is suggested as one of theirs', () => {
  note('n1', ['krebs cycle']);
  removeTag(db, alice, 'krebs cycle');

  updateDocument(db, alice, 'n1', { tags: ['Krebs cycle'] });

  expect(tagsGiven({ tags: ['Krebs cycle'] })).toEqual(['Krebs cycle']);
  expect(tagsGiven({ newTags: ['krebs cycle'] })).toEqual(['Krebs cycle']);
});

test('a tag taken off one note can be made again after the last note with it, an archived one, is deleted', () => {
  note('n1', ['krebs cycle']);
  note('n2', ['Krebs Cycle']);
  archiveNote(db, alice, 'n2');

  updateDocument(db, alice, 'n1', { tags: [] });
  deleteDocument(db, alice, 'n2');

  expect(tagsGiven({ newTags: ['krebs cycle'] })).toEqual(['krebs cycle']);
});
