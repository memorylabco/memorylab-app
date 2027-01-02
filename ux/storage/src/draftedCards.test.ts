import { editedAtOf, untouchedDraft, type Card } from '@memorylab/core';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { archiveNote, createNote, deleteDocument, editNote, getDocument, updateDocument } from './content';
import { saveConnection } from './connections';
import type { Database } from './database';
import { keepDraft, rewriteDraft } from './draftedCards';
import { mergeNotes } from './merges';
import { syncContent } from './sync';
import { contentServer, network, serverRequest, type ContentServer } from './test/contentServer';
import { openDatabase } from './test/nodeDatabase';

const alice = 'alice';
const capital = { title: 'Capital of Australia', content: 'Canberra, not Sydney.' };
const flashcard = { front: 'What is the capital of Australia?', back: 'Canberra', hint: 'Not Sydney' };
const cloze = { title: 'Australia', text: 'The capital of Australia is {{Canberra}}.' };
const own = { front: 'Australia’s capital?', back: 'Canberra', hint: '' };

let server: ContentServer;
let db: Database;
let opened = 0;

const device = () => openDatabase(`drafted-cards-${++opened}.db`);
const sync = (on: Database) => syncContent(on, alice, serverRequest(() => server));
const note = (on = db) => getDocument(on, alice, 'n1');
const write = (fields: Record<string, unknown> = {}) => createNote(db, alice, 'n1', { ...capital, tags: [], ...fields });
const keep = (card: Card | null, asked = capital, on = db) => keepDraft(on, alice, 'n1', asked, card);

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-03-01T09:00:00.000Z') });
  server = contentServer(alice);
  network.offline = false;
  db = device();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('a draft', () => {
  test('is kept as the flashcard of a note with no card, and known as a draft', () => {
    write();

    keep({ flashcard });

    expect(note()?.flashcard).toEqual(flashcard);
    expect(untouchedDraft(note()!)).toBe('flashcard');
  });

  test('is kept as a cloze with the answers its blanks hide', () => {
    write();

    keep({ cloze });

    expect(note()?.cloze).toEqual({ ...cloze, answers: ['Canberra'] });
    expect(untouchedDraft(note()!)).toBe('cloze');
  });

  test.each([
    ['a flashcard', { flashcard: own }],
    ['a cloze', { cloze: { title: '', text: 'It is {{Canberra}}.', answers: ['Canberra'] } }],
  ])('leaves a note that has %s of its own as it is', (_what, card) => {
    write(card);
    const before = note();

    keep({ flashcard });
    keep({ cloze });

    expect(note()).toEqual(before);
  });

  test('gives way to a later draft of the note, of either kind or none', () => {
    write();

    keep({ flashcard });
    keep({ cloze });
    expect(note()).not.toHaveProperty('flashcard');
    expect(untouchedDraft(note()!)).toBe('cloze');

    keep(null);
    expect(note()).not.toHaveProperty('cloze');
    keep({ flashcard });
    expect(untouchedDraft(note()!)).toBe('flashcard');
  });

  test.each([
    ['edited', () => updateDocument(db, alice, 'n1', { flashcard: { ...flashcard, back: 'Canberra, in the ACT' } })],
    ['edited in an app that knows nothing of drafts', () => editNote(db, alice, 'n1', { ...capital, flashcard: { ...flashcard, hint: '' } })],
    ['removed', () => updateDocument(db, alice, 'n1', { flashcard: undefined })],
  ])('that was %s is the person’s, and no later draft replaces it', (_how, change) => {
    write();
    keep({ flashcard });
    change();
    const before = note();

    keep({ cloze });
    keep(null);

    expect(untouchedDraft(note()!)).toBeUndefined();
    expect(note()).toEqual(before);
  });

  test.each([
    ['deleted', () => deleteDocument(db, alice, 'n1')],
    ['archived', () => archiveNote(db, alice, 'n1')],
    ['rewritten', () => updateDocument(db, alice, 'n1', { content: 'Wellington is the capital of New Zealand, and the windiest city.' })],
  ])('is dropped when the note was %s since it was asked for', (_how, change) => {
    write();
    change();
    const before = note();

    keep({ flashcard });

    expect(note()).toEqual(before);
  });

  test('is kept when only a word or two changed since it was asked for', () => {
    write();
    updateDocument(db, alice, 'n1', { content: 'Canberra, and not Sydney.' });

    keep({ flashcard });

    expect(note()).toMatchObject({ content: 'Canberra, and not Sydney.', flashcard });
  });

  test('is dropped when the note was merged into another, which is left as the merge made it', () => {
    createNote(db, alice, 'older', { title: 'Canberra', content: 'The capital of Australia.', tags: [] });
    write();
    const { id } = saveConnection(db, alice, { fromNoteId: 'n1', toNoteId: 'older', relation: 'sameIdea', madeBy: 'ai', state: 'toMerge' });
    mergeNotes(db, alice, id);
    const merged = getDocument(db, alice, 'older');

    keep({ flashcard });

    expect(note()).toBeUndefined();
    expect(getDocument(db, alice, 'older')).toEqual(merged);
  });

  test('reaches the person’s other devices, where it is still known as a draft', async () => {
    const other = device();
    write();
    await sync(db);
    keep({ flashcard });
    await sync(db);
    await sync(other);

    expect(note(other)?.flashcard).toEqual(flashcard);
    expect(untouchedDraft(note(other)!)).toBe('flashcard');
  });

  test.each(['/sync/push', '/sync/pull'])('stays when it comes while this device is sending the note, in its %s', async (during) => {
    write();
    const request = serverRequest(() => server);
    await syncContent(db, alice, async (path, init) => {
      const reply = await request(path, init);
      if (path === during) keep({ flashcard });
      return reply;
    });
    await sync(db);
    const other = device();
    await sync(other);

    expect(note()?.flashcard).toEqual(flashcard);
    expect(untouchedDraft(note(other)!)).toBe('flashcard');
  });

  test('leaves when the person last edited the note as it was', () => {
    write();
    const edited = editedAtOf(note()!);
    vi.advanceTimersByTime(60_000);

    keep({ flashcard });

    expect(editedAtOf(note()!)).toBe(edited);
  });

  test('is dropped when a word of a short note changed since it was asked for', () => {
    write({ title: 'chat', content: 'ca' });

    expect(keep({ flashcard }, { title: 'chat', content: 'ca' })).toBe(true);
    updateDocument(db, alice, 'n1', { content: 'cat' });
    expect(keep({ cloze }, { title: 'chat', content: 'ca' })).toBe(false);
  });

  test.each([
    ['text', { content: 'Canberra, not Sydney or Melbourne.' }],
    ['card', { flashcard: own }],
  ])('never undoes the %s another device gave the note while it was on its way', async (_what, edit) => {
    const other = device();
    write();
    await sync(db);
    await sync(other);
    vi.advanceTimersByTime(1000);
    updateDocument(other, alice, 'n1', edit);
    await sync(other);
    vi.advanceTimersByTime(1000);

    keep({ flashcard });
    await sync(db);
    await sync(other);

    expect(note()).toMatchObject(edit);
    expect(note(other)).toMatchObject(edit);
  });
});

describe('rewriting a draft', () => {
  test('puts another in its place, of the same kind or the other, still known as a draft', () => {
    write();
    keep({ flashcard });

    expect(rewriteDraft(db, alice, 'n1', { flashcard: own })).toBe(true);
    expect(note()?.flashcard).toEqual(own);
    expect(untouchedDraft(note()!)).toBe('flashcard');

    expect(rewriteDraft(db, alice, 'n1', { cloze })).toBe(true);
    expect(note()).not.toHaveProperty('flashcard');
    expect(untouchedDraft(note()!)).toBe('cloze');
  });

  test('works on an archived note too, as the person asked for it there', () => {
    write();
    keep({ flashcard });
    archiveNote(db, alice, 'n1');

    expect(rewriteDraft(db, alice, 'n1', { cloze })).toBe(true);

    expect(untouchedDraft(note()!)).toBe('cloze');
  });

  test('leaves a card the person has edited, or added beside the draft', () => {
    write();
    keep({ flashcard });
    updateDocument(db, alice, 'n1', { cloze: { title: '', text: 'It is {{Canberra}}.', answers: ['Canberra'] } });
    let before = note();
    expect(rewriteDraft(db, alice, 'n1', { cloze })).toBe(false);
    expect(note()).toEqual(before);

    updateDocument(db, alice, 'n1', { flashcard: own });
    before = note();
    expect(rewriteDraft(db, alice, 'n1', { flashcard })).toBe(false);
    expect(note()).toEqual(before);
  });
});
