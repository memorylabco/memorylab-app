import { nothingSettled } from '@memorylab/core';
import { beforeEach, expect, test } from 'vitest';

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
