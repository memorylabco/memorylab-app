import type { ContentDocument } from '@memorylab/core';
import { documentsToPush, getDocument, storePull, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { testStorage } from '../../test/testStorage';

const userId = 'ada';

// A note as v1's useCreateNote writes one from a page's insights, after sync brings it to this device.
const v1Note = (id: string, fields: Partial<ContentDocument> = {}): ContentDocument => ({
  id,
  userId,
  contentType: 'note',
  createdAt: 1,
  updatedAt: 1,
  _deleted: false,
  serverEtag: `etag-${id}`,
  title: id,
  content: 'Four complexes pass electrons along the inner membrane.',
  topicId: 'cells',
  referenceId: 'week-3',
  reviewData: {
    easeFactor: 2.5,
    interval: 1,
    repetitions: 0,
    nextReviewDate: '2026-11-30T00:00:00.000Z',
    createdAt: '2026-11-29T00:00:00.000Z',
    updatedAt: '2026-11-29T00:00:00.000Z',
  },
  ...fields,
});

function setUp(pulled: ContentDocument[] = []) {
  const app = testStorage();
  const page = {
    id: 'week-3',
    userId,
    contentType: 'page',
    title: 'Week 3',
    createdAt: 1,
    updatedAt: 1,
    _deleted: false,
  };
  storePull(app.db, userId, [page as ContentDocument, ...pulled], { token: 'pulled' });
  const notes = () =>
    (app.db as Database)
      .select({ document: content.document })
      .from(content)
      .where(eq(content.contentType, 'note'))
      .all()
      .map((row) => row.document);
  const pushed = () =>
    documentsToPush(app.db, userId)
      .map((doc) => doc.id)
      .sort();
  // As SQLite throws partway through a write, such as when the disk is full.
  const failSavingOf = (id: string) =>
    app.db.run(
      sql.raw(`CREATE TRIGGER fail_${id.replace(/\W/g, '_')} BEFORE INSERT ON content WHEN NEW.id = '${id}'
        BEGIN SELECT RAISE(ABORT, 'disk full'); END`),
    );
  return { ...app, notes, pushed, failSavingOf };
}

const drafts = [
  { id: 'n1', title: 'Chemiosmotic theory', content: 'The chain pumps protons; ATP synthase uses the flow back.' },
  { id: 'n2', title: 'Reception of Mitchell’s theory', content: 'Doubted for about ten years.' },
];

describe('saving notes extracted from a page', () => {
  it('saves each as a new note from the page, as v1 saves one, and marks each for the next push', async () => {
    const app = setUp();

    await app.storage.write('saveExtractedNotes', userId, 'week-3', drafts);

    const saved = getDocument(app.db, userId, 'n1')!;
    expect(saved).toMatchObject({ contentType: 'note', title: drafts[0]!.title, content: drafts[0]!.content, captureMethod: 'ownPage' });
    expect(saved.referenceId).toBe(v1Note('v1').referenceId);
    expect(saved.reviewData).toMatchObject({ repetitions: 0, nextReviewDate: expect.any(String) });
    expect(getDocument(app.db, userId, 'n2')?.referenceId).toBe('week-3');
    expect(app.pushed()).toEqual(['n1', 'n2']);
  });

  it('saves each in the deck named for it, or in none if that deck is gone or archived', async () => {
    const app = setUp([
      { ...v1Note('cells'), contentType: 'deck', title: 'Cell Biology' },
      { ...v1Note('old'), contentType: 'deck', title: 'Old deck', isArchived: true },
      { ...v1Note('dropped'), contentType: 'deck', title: 'Dropped', _deleted: true },
      v1Note('a-note'),
    ]);
    const into = (deckId: string | null) => ({ id: `in-${deckId}`, title: 'Chemiosmotic theory', content: 'The chain pumps protons.', deckId });

    await app.storage.write('saveExtractedNotes', userId, 'week-3', ['cells', 'old', 'dropped', 'a-note', 'unknown', null].map(into));

    const decks = app.notes().filter((note) => note.id.startsWith('in-')).map((note) => [note.id, note.topicId]);
    expect(Object.fromEntries(decks)).toEqual({
      'in-cells': 'cells',
      'in-old': null,
      'in-dropped': null,
      'in-a-note': null,
      'in-unknown': null,
      'in-null': null,
    });
  });

  it('saves none of them when one fails to save', async () => {
    const app = setUp();
    app.failSavingOf('n2');

    await expect(app.storage.write('saveExtractedNotes', userId, 'week-3', drafts)).rejects.toThrow('disk full');

    expect(app.notes()).toEqual([]);
    expect(app.pushed()).toEqual([]);
  });

  it('saves a note once when it is saved twice', async () => {
    const app = setUp();

    await Promise.all([
      app.storage.write('saveExtractedNotes', userId, 'week-3', drafts),
      app.storage.write('saveExtractedNotes', userId, 'week-3', drafts),
    ]);

    expect(
      app
        .notes()
        .map((note) => note.id)
        .sort(),
    ).toEqual(['n1', 'n2']);
  });
});

describe('the notes already saved from a page', () => {
  it('lists the notes v1 and v2 saved from it, but none archived, deleted, or saved from another page', async () => {
    const app = setUp([
      v1Note('from-v1'),
      v1Note('archived', { isArchived: true }),
      v1Note('deleted', { _deleted: true }),
      v1Note('other-page', { referenceId: 'week-4' }),
      v1Note('no-page', { referenceId: null }),
    ]);
    await app.storage.write('saveExtractedNotes', userId, 'week-3', [drafts[0]!]);

    const listed = await app.storage.read('notesFromPage', userId, 'week-3');

    expect(listed.map((note) => note.id).sort()).toEqual(['from-v1', 'n1']);
    expect(listed.find((note) => note.id === 'from-v1')).toMatchObject({ title: 'from-v1', topicId: 'cells' });
  });
});
