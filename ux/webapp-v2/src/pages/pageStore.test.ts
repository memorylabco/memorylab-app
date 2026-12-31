import type { ContentDocument } from '@memorylab/core';
import { createNote, documentsToPush, getDocument, storePull, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { and, eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { testStorage } from '../test/testStorage';

const userId = 'ada';

const doc = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

// Pages as sync stores them, with nothing left to push.
function pagesFromServer(db: Database, pages: Record<string, Partial<ContentDocument>>) {
  const documents = Object.entries(pages).map(
    ([id, fields]): ContentDocument => ({
      id,
      userId,
      contentType: 'page',
      title: id,
      content: doc(id),
      createdAt: 1,
      updatedAt: 1,
      _deleted: false,
      serverEtag: `etag-${id}`,
      ...fields,
    }),
  );
  storePull(db, userId, documents, { token: 'pulled' });
}

// thesis › week-3 › mitchell › figures, with trip beside thesis.
const fourLevels = {
  thesis: {},
  'week-3': { parentId: 'thesis' },
  mitchell: { parentId: 'week-3' },
  figures: { parentId: 'mitchell' },
  trip: {},
};

function setUp(pages: Record<string, Partial<ContentDocument>> = fourLevels) {
  const app = testStorage();
  pagesFromServer(app.db, pages);
  const row = (id: string) =>
    app.db
      .select({ document: content.document, archived: content.archived, deleted: content.deleted })
      .from(content)
      .where(and(eq(content.userId, userId), eq(content.id, id)))
      .get();
  const pushed = () => documentsToPush(app.db, userId).map((page) => page.id).sort();
  // As SQLite throws partway through a write, such as when the disk is full.
  const failSavingOf = (id: string) =>
    app.db.run(
      sql.raw(`CREATE TRIGGER fail_${id.replace(/\W/g, '_')} BEFORE UPDATE ON content WHEN NEW.id = '${id}'
        BEGIN SELECT RAISE(ABORT, 'disk full'); END`),
    );
  return { ...app, row, pushed, failSavingOf };
}

describe('archiving a page', () => {
  it('archives every sub-page beneath it, at any depth, and marks each for the next push', async () => {
    const app = setUp();

    await app.storage.write('archivePage', userId, 'thesis');

    for (const id of ['thesis', 'week-3', 'mitchell', 'figures']) expect(app.row(id)?.archived, id).toBe(true);
    expect(app.row('trip')?.archived).toBe(false);
    expect(app.pushed()).toEqual(['figures', 'mitchell', 'thesis', 'week-3']);
  });

  it('archives the sub-pages beneath a sub-page that was already archived', async () => {
    const app = setUp({ ...fourLevels, mitchell: { parentId: 'week-3', isArchived: true } });

    await app.storage.write('archivePage', userId, 'thesis');

    expect(app.row('figures')?.archived).toBe(true);
  });

  it('says which pages it archived, leaving out a sub-page archived before', async () => {
    const app = setUp({ ...fourLevels, mitchell: { parentId: 'week-3', isArchived: true } });

    const archived = await app.storage.write('archivePage', userId, 'thesis');

    expect([...archived].sort()).toEqual(['figures', 'thesis', 'week-3']);
  });

  it('archives nothing when a sub-page fails to save', async () => {
    const app = setUp();
    app.failSavingOf('mitchell');

    await expect(app.storage.write('archivePage', userId, 'thesis')).rejects.toThrow('disk full');

    for (const id of ['thesis', 'week-3', 'mitchell', 'figures']) expect(app.row(id)?.archived, id).toBe(false);
    expect(app.pushed()).toEqual([]);
  });
});

describe('deleting a page', () => {
  it('deletes every sub-page beneath it, at any depth, and marks each for the next push', async () => {
    const app = setUp({ ...fourLevels, mitchell: { parentId: 'week-3', isArchived: true } });

    await app.storage.write('deletePage', userId, 'thesis');

    for (const id of ['thesis', 'week-3', 'mitchell', 'figures']) expect(app.row(id)?.deleted, id).toBe(true);
    expect(app.row('trip')?.deleted).toBe(false);
    expect(app.pushed()).toEqual(['figures', 'mitchell', 'thesis', 'week-3']);
  });

  it('keeps the notes saved from it', async () => {
    const app = setUp();
    createNote(app.db, userId, 'n1', { title: 'ATP', content: 'ATP synthase', topicId: 'd1', referenceId: 'week-3' });

    await app.storage.write('deletePage', userId, 'thesis');

    expect(getDocument(app.db, userId, 'n1')).toMatchObject({ topicId: 'd1', referenceId: 'week-3' });
  });

  it('deletes nothing when a sub-page fails to save', async () => {
    const app = setUp();
    app.failSavingOf('figures');

    await expect(app.storage.write('deletePage', userId, 'thesis')).rejects.toThrow('disk full');

    for (const id of ['thesis', 'week-3', 'mitchell', 'figures']) expect(app.row(id)?.deleted, id).toBe(false);
    expect(app.pushed()).toEqual([]);
  });
});

describe('unarchiving a page', () => {
  it('restores it and every sub-page beneath it, leaving the pages above it archived and its parent unchanged', async () => {
    const archived = { isArchived: true };
    const app = setUp({
      thesis: archived,
      'week-3': { parentId: 'thesis', ...archived },
      mitchell: { parentId: 'week-3', ...archived },
      figures: { parentId: 'mitchell', ...archived },
    });

    await app.storage.write('unarchivePage', userId, 'week-3');

    expect(app.row('thesis')?.archived).toBe(true);
    for (const id of ['week-3', 'mitchell', 'figures']) expect(app.row(id)?.archived, id).toBe(false);
    expect(getDocument(app.db, userId, 'week-3')?.parentId).toBe('thesis');
    expect(app.pushed()).toEqual(['figures', 'mitchell', 'week-3']);
  });
});

describe('bringing back pages just archived', () => {
  it('restores only the pages named, leaving a sub-page archived before archived', async () => {
    const app = setUp({ ...fourLevels, mitchell: { parentId: 'week-3', isArchived: true } });
    const archived = await app.storage.write('archivePage', userId, 'thesis');

    await app.storage.write('restorePages', userId, archived);

    for (const id of ['thesis', 'week-3', 'figures']) expect(app.row(id)?.archived, id).toBe(false);
    expect(app.row('mitchell')?.archived).toBe(true);
  });

  it('restores nothing but pages', async () => {
    const app = setUp();
    createNote(app.db, userId, 'n1', { title: 'ATP', content: 'ATP synthase', topicId: null });
    await app.storage.write('archiveNote', userId, 'n1');

    await app.storage.write('restorePages', userId, ['n1']);

    expect(app.row('n1')?.archived).toBe(true);
  });
});

describe('moving a page', () => {
  it('puts it under the page it moves to, keeping its topicId, and marks it for the next push', async () => {
    const app = setUp({ ...fourLevels, trip: { topicId: 'old-topic' } });

    await app.storage.write('movePage', userId, 'trip', 'mitchell');

    expect(getDocument(app.db, userId, 'trip')).toMatchObject({ parentId: 'mitchell', topicId: 'old-topic' });
    expect(app.pushed()).toEqual(['trip']);
  });

  it('puts it at the top level', async () => {
    const app = setUp();

    await app.storage.write('movePage', userId, 'mitchell', null);

    expect(getDocument(app.db, userId, 'mitchell')?.parentId).toBeNull();
  });

  it.each([
    ['itself', 'thesis', {}],
    ['one of its sub-pages', 'week-3', {}],
    ['a sub-page several levels down', 'figures', {}],
    ['a sub-page beneath an archived sub-page', 'figures', { mitchell: { parentId: 'week-3', isArchived: true } }],
  ])('refuses to put it under %s, and changes nothing', async (_, target, changes) => {
    const app = setUp({ ...fourLevels, ...changes });

    await expect(app.storage.write('movePage', userId, 'thesis', target)).rejects.toThrow();

    expect(getDocument(app.db, userId, 'thesis')?.parentId).toBeUndefined();
    expect(app.pushed()).toEqual([]);
  });

  it('refuses to put it under a page that was deleted, or under something that is not a page', async () => {
    const app = setUp({ ...fourLevels, gone: { _deleted: true } });
    createNote(app.db, userId, 'n1', { title: 'ATP', content: '' });

    await expect(app.storage.write('movePage', userId, 'trip', 'gone')).rejects.toThrow();
    await expect(app.storage.write('movePage', userId, 'trip', 'n1')).rejects.toThrow();

    expect(getDocument(app.db, userId, 'trip')?.parentId).toBeUndefined();
  });
});

describe("saving a page's text", () => {
  const text = (title: string, body: unknown) => ({ title, content: JSON.stringify(body) });

  it('creates a new page as v1 stores one, with its content as TipTap JSON, under the page it was started in', async () => {
    const app = setUp();

    await app.storage.write('savePageText', userId, 'p1', text('Figures', doc('Redraw')), {
      bases: [],
      mayCreate: true,
      parentId: 'thesis',
    });

    expect(getDocument(app.db, userId, 'p1')).toMatchObject({
      contentType: 'page',
      title: 'Figures',
      content: doc('Redraw'),
      parentId: 'thesis',
    });
  });

  it('saves over the text it started from, keeping the page’s topicId and parent', async () => {
    const app = setUp({ ...fourLevels, 'week-3': { parentId: 'thesis', topicId: 'old-topic' } });

    const saved = await app.storage.write('savePageText', userId, 'week-3', text('Week 3 — Energy', doc('ATP')), {
      bases: [text('week-3', doc('week-3'))],
      mayCreate: false,
      parentId: null,
    });

    expect(saved).toEqual({ kind: 'saved' });
    expect(getDocument(app.db, userId, 'week-3')).toMatchObject({
      title: 'Week 3 — Energy',
      content: doc('ATP'),
      parentId: 'thesis',
      topicId: 'old-topic',
    });
  });

  it('does not write over a text saved elsewhere, and returns that text', async () => {
    const app = setUp();

    const saved = await app.storage.write('savePageText', userId, 'trip', text('Trip', doc('Mine')), {
      bases: [text('trip', doc('Older'))],
      mayCreate: false,
      parentId: null,
    });

    expect(saved).toEqual({ kind: 'conflict', stored: text('trip', doc('trip')) });
    expect(getDocument(app.db, userId, 'trip')?.content).toEqual(doc('trip'));
  });
});

describe("a page's family", () => {
  it('lists the pages that are not archived, and every page beneath this one, archived or not', async () => {
    const app = setUp({ ...fourLevels, mitchell: { parentId: 'week-3', isArchived: true }, gone: { _deleted: true } });

    const family = await app.storage.read('pageFamily', userId, 'week-3');

    expect(family.pages.map((page) => page.id).sort()).toEqual(['figures', 'thesis', 'trip', 'week-3']);
    expect([...family.below].sort()).toEqual(['figures', 'mitchell']);
  });

  it('ends where the parents form a loop', async () => {
    const app = setUp({ a: { parentId: 'b' }, b: { parentId: 'a' } });

    const family = await app.storage.read('pageFamily', userId, 'a');

    expect(family.below).toEqual(['b']);
  });
});
