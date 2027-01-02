import { beforeEach, describe, expect, test } from 'vitest';

import { createNote, editNote, getDocument, updateDocument } from './content';
import type { Database } from './database';
import { keepDraft, rewriteDraft } from './draftedCards';
import { writeLinkedNote } from './graph';
import { syncContent } from './sync';
import { contentServer, network, serverRequest, type ContentServer } from './test/contentServer';
import { openDatabase } from './test/nodeDatabase';

const alice = 'alice';
const capital = { title: 'Capital of Australia', content: 'Canberra, not Sydney.' };
const drafted = { front: 'What is the capital of Australia?', back: 'Canberra', hint: '' };
const own = { front: 'Australia’s capital?', back: 'Canberra', hint: '' };
const cloze = { title: 'Australia', text: 'The capital of Australia is {{Canberra}}.' };

let server: ContentServer;
let db: Database;
let opened = 0;

const device = () => openDatabase(`how-notes-are-made-${++opened}.db`);
const sync = (on: Database) => syncContent(on, alice, serverRequest(() => server));
const note = (on = db) => getDocument(on, alice, 'n1')!;
const write = (fields: Record<string, unknown> = {}) => createNote(db, alice, 'n1', { ...capital, tags: [], ...fields });
const draft = () => keepDraft(db, alice, 'n1', capital, { flashcard: drafted });

beforeEach(() => {
  server = contentServer(alice);
  network.offline = false;
  db = device();
});

describe('how a note came to be', () => {
  test('is written by hand, unless the app says another way', () => {
    write();
    createNote(db, alice, 'n2', { ...capital, captureMethod: 'ownPage' });
    writeLinkedNote(db, alice, 'n3', 'Canberra');

    expect(['n1', 'n2', 'n3'].map((id) => getDocument(db, alice, id)?.captureMethod)).toEqual(['written', 'ownPage', 'written']);
  });

  test('reaches the server and the person’s other devices, and stays as the note is edited there', async () => {
    const other = device();
    write();
    await sync(db);
    await sync(other);
    editNote(other, alice, 'n1', { ...capital, title: 'Australia’s capital' });
    await sync(other);
    await sync(db);

    expect(server.get('n1')).toMatchObject({ captureMethod: 'written' });
    expect(note()).toMatchObject({ title: 'Australia’s capital', captureMethod: 'written' });
  });

  test('is left unrecorded on a note from before, as it is edited', async () => {
    server.save({ id: 'n1', ...capital });
    await sync(db);

    editNote(db, alice, 'n1', { ...capital, title: 'Australia’s capital' });

    expect(note()).not.toHaveProperty('captureMethod');
  });
});

describe('how a note’s exercise came to be', () => {
  test.each([
    ['there is none', () => write(), {}],
    ['the person wrote it', () => write({ flashcard: own }), { flashcard: own }],
    ['the AI drafted it and it was kept', () => (write(), draft()), { flashcard: drafted, draftedCard: { flashcard: drafted } }],
    [
      'the AI drafted it and it was edited',
      () => (write(), draft(), updateDocument(db, alice, 'n1', { flashcard: own })),
      { flashcard: own, draftedCard: { flashcard: drafted } },
    ],
    [
      'the AI drafted it and it was removed',
      () => (write(), draft(), updateDocument(db, alice, 'n1', { flashcard: undefined })),
      { draftedCard: { flashcard: drafted } },
    ],
  ])('can be told from the server’s copy when %s', async (_how, make, cards) => {
    make();
    await sync(db);

    const { flashcard, cloze, draftedCard } = server.get('n1')!;
    expect({ flashcard, cloze, draftedCard }).toEqual(cards);
  });
});

describe('rewrites of a note’s exercise', () => {
  test('are counted, of either kind, across devices', async () => {
    const other = device();
    write();
    draft();
    expect(note()).not.toHaveProperty('exerciseRewrites');

    rewriteDraft(db, alice, 'n1', { flashcard: own });
    await sync(db);
    await sync(other);
    rewriteDraft(other, alice, 'n1', { cloze });
    await sync(other);

    expect(server.get('n1')).toMatchObject({ exerciseRewrites: 2 });
  });

  test('aren’t counted when the exercise is the person’s own, which stays', () => {
    write({ flashcard: own });

    rewriteDraft(db, alice, 'n1', { flashcard: drafted });

    expect(note()).not.toHaveProperty('exerciseRewrites');
  });
});
