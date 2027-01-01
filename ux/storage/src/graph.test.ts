import { beforeEach, describe, expect, it } from 'vitest';

import { createDocument, deleteDocument, getDocument } from './content';
import { removeConnection, saveConnection } from './connections';
import type { Database } from './database';
import { graphContent, writeLinkedNote } from './graph';
import { openDatabase } from './test/nodeDatabase';

const alice = 'alice';

let db: Database;
let opened = 0;

beforeEach(async () => {
  db = await openDatabase(`graph-${++opened}.db`);
});

const note = (id: string, fields: Record<string, unknown> = {}) =>
  createDocument(db, { id, userId: alice, contentType: 'note', title: id, content: '', tags: [], topicId: null, ...fields });

const deck = (id: string, color: string, isArchived = false) =>
  createDocument(db, { id, userId: alice, contentType: 'deck', title: id, customization: { color }, isArchived });

describe('graphContent', () => {
  it('gives each note not archived or deleted, with its deck’s colour, whether the deck is archived or not', () => {
    deck('cells', '#FBA73B');
    deck('genetics', '#E9C46A', true);
    note('krebs', { title: 'Krebs cycle', topicId: 'cells' });
    note('punnett', { topicId: 'genetics' });
    note('ser', { title: '  ' });
    note('golgi', { isArchived: true });
    note('ribosomes');
    deleteDocument(db, alice, 'ribosomes');

    const notes = graphContent(db, alice).notes;

    expect(notes).toEqual(
      expect.arrayContaining([
        { id: 'krebs', title: 'Krebs cycle', deckId: 'cells', color: '#FBA73B', unwritten: [] },
        { id: 'punnett', title: 'punnett', deckId: 'genetics', color: '#E9C46A', unwritten: [] },
        { id: 'ser', title: 'Untitled note', deckId: null, unwritten: [] },
      ]),
    );
    expect(notes).toHaveLength(3);
  });

  it('gives each deck, archived or not, with its colour, and each topic', () => {
    deck('cells', '#FBA73B');
    deck('genetics', '#E9C46A', true);
    deck('gone', '#9CC3A3');
    deleteDocument(db, alice, 'gone');
    createDocument(db, { id: 'biology', userId: alice, contentType: 'topic', title: 'Biology' });

    const { decks } = graphContent(db, alice);

    expect(decks).toHaveLength(3);
    expect(decks).toEqual(
      expect.arrayContaining([
        { id: 'cells', title: 'cells', color: '#FBA73B', topic: false },
        { id: 'genetics', title: 'genetics', color: '#E9C46A', topic: false },
        { id: 'biology', title: 'Biology', topic: true },
      ]),
    );
  });

  it('gives the titles a note’s links name for notes not written yet, and not the notes its other links name', () => {
    note('krebs');
    note('mitochondria', { content: 'See [[krebs|Krebs cycle]], [[ATP synthase]] and [[Cristae]].' });

    const mitochondria = graphContent(db, alice).notes.find((found) => found.id === 'mitochondria');

    expect(mitochondria?.unwritten).toEqual(['ATP synthase', 'Cristae']);
  });

  it('gives every connection, whatever its state', () => {
    note('a');
    note('b');
    note('c');
    const applied = saveConnection(db, alice, { fromNoteId: 'a', toNoteId: 'b', relation: 'causes', reason: 'Because.' });
    const removed = removeConnection(db, alice, saveConnection(db, alice, { fromNoteId: 'a', toNoteId: 'c' }).id);

    expect(graphContent(db, alice).connections).toEqual(expect.arrayContaining([applied, removed]));
    expect(graphContent(db, alice).connections).toHaveLength(2);
  });
});

describe('writeLinkedNote', () => {
  it('writes the note a link names, and points every note’s link at it, archived notes too', () => {
    note('mitochondria', { content: 'See [[Krebs cycle]], twice: [[Krebs cycle]].' });
    note('respiration', { content: 'Then the [[Krebs cycle $&]].', isArchived: true });

    writeLinkedNote(db, alice, 'krebs', 'Krebs cycle');
    writeLinkedNote(db, alice, 'dollars', 'Krebs cycle $&');

    expect(getDocument(db, alice, 'krebs')).toMatchObject({ contentType: 'note', title: 'Krebs cycle', content: '' });
    expect(getDocument(db, alice, 'mitochondria')?.content).toBe('See [[krebs|Krebs cycle]], twice: [[krebs|Krebs cycle]].');
    expect(getDocument(db, alice, 'respiration')?.content).toBe('Then the [[dollars|Krebs cycle $&]].');
  });

  it('keeps a table that holds the link a table', () => {
    note('steps', { content: 'See [[Krebs cycle]].\n\n| Step | Note |\n| --- | --- |\n| 1 | [[Krebs cycle]] |' });

    writeLinkedNote(db, alice, 'krebs', 'Krebs cycle');

    expect(getDocument(db, alice, 'steps')?.content).toBe(
      'See [[krebs|Krebs cycle]].\n\n| Step | Note |\n| --- | --- |\n| 1 | [[krebs\\|Krebs cycle]] |',
    );
  });
});
