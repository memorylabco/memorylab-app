import { deckSwatches, type ContentDocument } from '@memorylab/core';
import { createDocument, deleteDocument, storePull } from '@memorylab/storage';
import { act, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { homeDatabase } from '../home/test/openHome';
import { finishFirstSync } from '../sync/syncStatus';
import { closeApps, openApp } from '../test/renderApp';

// Local times; 26 November 2026, ten to midnight.
const at = (day: number, hours = 9, minutes = 0) => new Date(2026, 10, day, hours, minutes);
const now = at(26, 23, 50);

const due = (time: Date) => ({ reviewData: { repetitions: 3, nextReviewDate: time.toISOString() } });

const [orange, yellow, , blue] = deckSwatches;

let home: ReturnType<typeof homeDatabase>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now });
  home = homeDatabase();
});

afterEach(() => {
  closeApps();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const sidebar = () => screen.getByRole('navigation', { name: 'Main' });
const navLink = (name: RegExp) => within(sidebar()).getByRole('link', { name });
const decksSection = () => within(sidebar()).getByRole('region', { name: 'Decks' });
const pagesSection = () => within(sidebar()).getByRole('region', { name: 'Pages' });

/** The topic headings in the Decks tree, each followed by the rows under it. */
function deckTree() {
  return within(decksSection())
    .getAllByRole('button', { expanded: true })
    .map((topic) => {
      const rows = within(topic.closest('li')!).getAllByRole('link');
      return [topic.textContent, rows.map((row) => row.textContent)];
    });
}

/** The Pages tree, each page indented by its depth. */
function pageTree() {
  const lines: string[] = [];
  const walk = (list: HTMLElement, depth: number) => {
    for (const item of within(list).getAllByRole('listitem').filter((li) => li.parentElement === list)) {
      lines.push(`${'  '.repeat(depth)}${within(item).getAllByRole('link')[0]!.textContent}`);
      const children = item.querySelector(':scope > ul');
      if (children) walk(children as HTMLElement, depth + 1);
    }
  };
  walk(pagesSection().querySelector('ul')!, 0);
  return lines;
}

async function expandAllPages() {
  for (;;) {
    const closed = within(pagesSection()).queryAllByRole('button', { expanded: false });
    if (closed.length === 0) return;
    await act(async () => closed[0]!.click());
  }
}

async function openHome() {
  await home.openHome();
  return sidebar();
}

describe("the sidebar's counts", () => {
  beforeEach(() => {
    home.deck('cells', 'Cell Biology');
    home.deck('old', 'Old deck', { isArchived: true });
    home.deck('gone', 'Gone deck');
    home.note('overdue', { ...due(at(20)), topicId: 'cells' });
    home.note('tonight', due(at(26, 23, 59)));
    home.note('after-midnight', due(at(27, 0, 10)));
    home.note('archived', { ...due(at(20)), isArchived: true });
    home.note('deleted', due(at(20)));
    deleteDocument(home.db, home.userId, 'deleted');
    home.note('in-archived-deck', { ...due(at(20)), topicId: 'old' });
    home.note('in-deleted-deck', { ...due(at(21)), topicId: 'gone' });
    deleteDocument(home.db, home.userId, 'gone');
    home.note('new', { content: 'never revised' });
  });

  it("count Revise's notes due today and All notes' notes, as Home does", async () => {
    await openHome();

    const homeDue = screen.getByRole('region', { name: 'Today’s revision' }).textContent!.match(/(\d+) notes? due/)![1];
    const homeNotes = screen.getByRole('img', { name: /^\d+ notes:/ }).getAttribute('aria-label')!.split(' ')[0];
    expect(homeDue).toBe('3');
    expect(homeNotes).toBe('6');
    await waitFor(() => expect(navLink(/^Revise/)).toHaveTextContent(`Revise ${homeDue} due`));
    expect(navLink(/^All notes/)).toHaveTextContent(`All notes ${homeNotes}`);
  });

  it('count again after a write', async () => {
    await openHome();
    await waitFor(() => expect(navLink(/^Revise/)).toHaveTextContent('Revise 3 due'));

    await act(() => home.storage.write('createNote', home.userId, 'another', { title: 'Another', content: '' }));
    await act(() => home.storage.write('updateDocument', home.userId, 'tonight', { isArchived: true }));

    await waitFor(() => expect(navLink(/^All notes/)).toHaveTextContent('All notes 6'));
    expect(navLink(/^Revise/)).toHaveTextContent('Revise 2 due');
  });
});

describe("the sidebar's decks", () => {
  it('group decks under their topics, shown as paths, with their colours and notes due, then Ungrouped', async () => {
    createDocument(home.db, { id: 'languages', userId: home.userId, contentType: 'topic', title: 'Languages' });
    createDocument(home.db, { id: 'spanish', userId: home.userId, contentType: 'topic', title: 'Spanish', parentId: 'languages' });
    createDocument(home.db, { id: 'biology', userId: home.userId, contentType: 'topic', title: 'Biology' });
    home.deck('verbs', 'Spanish verbs', { topicId: 'spanish', customization: { color: blue.hex } });
    home.deck('genetics', 'Genetics', { topicId: 'biology', customization: { color: yellow.hex } });
    home.deck('cells', 'Cell Biology', { topicId: 'biology', customization: { color: orange.hex } });
    home.deck('odds', 'Odds and ends');
    home.deck('shelved', 'Shelved', { topicId: 'biology', isArchived: true });
    home.deck('binned', 'Binned', { topicId: 'biology' });
    deleteDocument(home.db, home.userId, 'binned');
    home.note('c1', { ...due(at(25)), topicId: 'cells' });
    home.note('c2', { ...due(at(26, 12)), topicId: 'cells' });
    home.note('c3', { ...due(at(27, 12)), topicId: 'cells' });
    home.note('v1', { ...due(at(24)), topicId: 'verbs' });
    home.note('loose', due(at(24)));
    home.note('loose-later', due(at(30)));
    home.note('was-binned', { ...due(at(23)), topicId: 'binned' });

    await openHome();

    await waitFor(() =>
      expect(deckTree()).toEqual([
        ['Biology', ['Cell Biology 2 due', 'Genetics']],
        ['Languages › Spanish', ['Spanish verbs 1 due']],
        ['Ungrouped', ['Odds and ends', 'Not in a deck 2 due']],
      ]),
    );
    const swatch = (deck: RegExp) => within(within(decksSection()).getByRole('link', { name: deck })).getByTestId('deck-swatch');
    expect(swatch(/^Cell Biology/)).toHaveStyle({ backgroundColor: orange.hex });
    expect(swatch(/^Spanish verbs/)).toHaveStyle({ backgroundColor: blue.hex });
    expect(within(decksSection()).getByRole('link', { name: /^Not in a deck/ })).toHaveAttribute(
      'href',
      '/notes?filter=ungrouped',
    );
  });

  it('show Ungrouped only for decks without a topic, or notes without a deck', async () => {
    createDocument(home.db, { id: 'biology', userId: home.userId, contentType: 'topic', title: 'Biology' });
    home.deck('cells', 'Cell Biology', { topicId: 'biology' });
    home.note('c1', { topicId: 'cells' });

    await openHome();

    await waitFor(() => expect(deckTree()).toEqual([['Biology', ['Cell Biology']]]));
  });

  it('put a deck whose topic was deleted under Ungrouped', async () => {
    createDocument(home.db, { id: 'biology', userId: home.userId, contentType: 'topic', title: 'Biology' });
    home.deck('cells', 'Cell Biology', { topicId: 'biology' });
    deleteDocument(home.db, home.userId, 'biology');

    await openHome();

    await waitFor(() => expect(deckTree()).toEqual([['Ungrouped', ['Cell Biology']]]));
  });
});

describe("the sidebar's pages", () => {
  const page = (id: string, title: string, fields: Record<string, unknown> = {}) =>
    createDocument(home.db, { id, userId: home.userId, contentType: 'page', title, content: 'A long body', ...fields });

  it('nest to any depth under their parents, leaving out archived and deleted pages', async () => {
    page('thesis', 'Thesis reading');
    page('week-3', 'Week 3', { parentId: 'thesis' });
    page('atp', 'ATP synthase', { parentId: 'week-3' });
    page('etc', 'Electron transport', { parentId: 'week-3' });
    page('week-4', 'Week 4', { parentId: 'thesis', isArchived: true });
    page('interviews', 'Interview prep');
    page('drafts', 'Drafts');
    deleteDocument(home.db, home.userId, 'drafts');

    await openHome();
    await waitFor(() => expect(pageTree()).toEqual(['Interview prep', 'Thesis reading']));
    await expandAllPages();

    expect(pageTree()).toEqual(['Interview prep', 'Thesis reading', '  Week 3', '    ATP synthase', '    Electron transport']);
  });

  it('show a page whose parent is gone at the top level', async () => {
    page('deleted-parent', 'Deleted parent');
    page('orphan', 'Orphan', { parentId: 'deleted-parent' });
    deleteDocument(home.db, home.userId, 'deleted-parent');
    page('archived-parent', 'Archived parent', { isArchived: true });
    page('stray', 'Stray', { parentId: 'archived-parent' });
    page('lost', 'Lost', { parentId: 'never-synced' });

    await openHome();

    await waitFor(() => expect(pageTree()).toEqual(['Lost', 'Orphan', 'Stray']));
  });

  it('follow a page moved to another parent', async () => {
    page('a', 'A');
    page('b', 'B');
    await openHome();
    await waitFor(() => expect(pageTree()).toEqual(['A', 'B']));

    await act(() => home.storage.write('updateDocument', home.userId, 'b', { parentId: 'a' }));
    await waitFor(() => expect(pageTree()).toEqual(['A']));
    await expandAllPages();

    expect(pageTree()).toEqual(['A', '  B']);
  });
});

describe('the sync state', () => {
  const pulled = (doc: Partial<ContentDocument> & { id: string }) =>
    ({ userId: home.userId, contentType: 'note', title: doc.id, content: '', createdAt: 1, updatedAt: 1, _deleted: false, ...doc }) as ContentDocument;

  const syncState = () => screen.getByRole('banner');

  function goOffline() {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
  }

  function goOnline() {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    window.dispatchEvent(new Event('online'));
  }

  beforeEach(() => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  });

  it('says Synced once sync has caught up and nothing is unsent', async () => {
    storePull(home.db, home.userId, [pulled({ id: 'from-server' })], { token: 't1' });
    finishFirstSync(home.db, home.userId);

    await openHome();

    await waitFor(() => expect(syncState()).toHaveTextContent('Synced'));
    expect(syncState()).not.toHaveTextContent('Syncing');
  });

  it('says Syncing while an edit has not reached the server, and Synced once it has', async () => {
    storePull(home.db, home.userId, [pulled({ id: 'from-server' })], { token: 't1' });
    finishFirstSync(home.db, home.userId);
    await openHome();
    await waitFor(() => expect(syncState()).toHaveTextContent('Synced'));

    await act(() => home.storage.write('updateDocument', home.userId, 'from-server', { title: 'Edited' }));

    await waitFor(() => expect(syncState()).toHaveTextContent('Syncing…'));
    expect(syncState()).not.toHaveTextContent('Synced');

    const edited = await home.storage.read('getDocument', home.userId, 'from-server');
    await act(() => home.storage.write('storePush', home.userId, [edited!], []));

    await waitFor(() => expect(syncState()).toHaveTextContent('Synced'));
  });

  it('stops saying Synced once storage fails to read again after an edit', async () => {
    storePull(home.db, home.userId, [pulled({ id: 'from-server' })], { token: 't1' });
    finishFirstSync(home.db, home.userId);
    await openHome();
    await waitFor(() => expect(syncState()).toHaveTextContent('Synced'));

    home.refuseReads('disk I/O error');
    await act(() => home.storage.write('updateDocument', home.userId, 'from-server', { title: 'Edited' }));

    await waitFor(() => expect(syncState()).toHaveTextContent('Syncing…'));
    expect(syncState()).not.toHaveTextContent('Synced');
  });

  it('says Syncing until the first sync has caught up', async () => {
    storePull(home.db, home.userId, [pulled({ id: 'from-server' })], { token: 't1' });

    await openHome();

    await waitFor(() => expect(syncState()).toHaveTextContent('Syncing…'));
    expect(syncState()).not.toHaveTextContent('Synced');
  });

  it('says Offline, saved on this device, whenever the browser is offline, edits unsent or not', async () => {
    storePull(home.db, home.userId, [pulled({ id: 'from-server' })], { token: 't1' });
    finishFirstSync(home.db, home.userId);
    await openHome();
    await waitFor(() => expect(syncState()).toHaveTextContent('Synced'));

    act(goOffline);
    expect(syncState()).toHaveTextContent('Offline · saved on this device');

    await act(() => home.storage.write('updateDocument', home.userId, 'from-server', { title: 'Edited offline' }));
    expect(syncState()).toHaveTextContent('Offline · saved on this device');
    expect(syncState()).not.toHaveTextContent('Syncing');

    act(goOnline);
    await waitFor(() => expect(syncState()).toHaveTextContent('Syncing…'));
  });
});
