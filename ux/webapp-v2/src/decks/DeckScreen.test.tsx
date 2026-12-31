import { deckSwatches, schedulingSettings } from '@memorylab/core';
import { createDocument, deleteDocument, getDocument, saveRating } from '@memorylab/storage';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { homeDatabase } from '../home/test/openHome';
import { closeApps, currentPath, openApp } from '../test/renderApp';

// Local times; 26 November 2026, ten to midnight.
const at = (day: number, hours = 9, minutes = 0) => new Date(2026, 10, day, hours, minutes);
const now = at(26, 23, 50);

const due = (time: Date) => ({ reviewData: { repetitions: 3, nextReviewDate: time.toISOString() } });
const flashcard = { flashcard: { front: 'Front', back: 'Back' } };
const cloze = { cloze: { text: 'The {{c1::answer}}' } };

const [orange] = deckSwatches;

let home: ReturnType<typeof homeDatabase>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now });
  home = homeDatabase();
});

afterEach(() => {
  closeApps();
  vi.useRealTimers();
});

/** Writes a note as last edited at `edited`. */
function noteEditedAt(edited: Date, id: string, fields: Record<string, unknown> = {}) {
  vi.setSystemTime(edited);
  home.note(id, fields);
  vi.setSystemTime(now);
}

async function openDeck(deckId: string) {
  openApp(`/decks/${deckId}`, home.firebase, home.storage);
  return screen.findByRole('heading', { level: 1 });
}

const main = () => screen.getByRole('main');
const sidebar = () => screen.getByRole('navigation', { name: 'Main' });
const notesTable = () => screen.getByRole('table', { name: 'Notes' });
const filters = () => screen.getByRole('tablist', { name: 'Filter notes' });

function counts() {
  const region = screen.getByRole('region', { name: 'Counts' });
  const terms = within(region).getAllByRole('term').map((term) => term.textContent);
  const values = within(region).getAllByRole('definition').map((value) => value.textContent);
  return Object.fromEntries(terms.map((term, i) => [term, values[i]]));
}

/** Each row of the table as the text of its cells, the note's title first. */
function rows() {
  return within(notesTable())
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent));
}

/** The title each row's link opens. */
const shownNotes = () =>
  within(notesTable())
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getByRole('link').textContent);

describe('a deck', () => {
  beforeEach(() => {
    createDocument(home.db, { id: 'biology', userId: home.userId, contentType: 'topic', title: 'Biology' });
    home.deck('cells', 'Cell Biology', { topicId: 'biology', customization: { color: orange.hex } });
    home.deck('verbs', 'Spanish verbs');
  });

  it('shows its name, its topic and the counts of its notes, cards and reviews due', async () => {
    home.note('mitochondria', { ...due(at(20)), ...flashcard, ...cloze, topicId: 'cells' });
    home.note('ribosomes', { ...due(at(26, 23, 59)), ...flashcard, topicId: 'cells' });
    home.note('golgi', { ...due(at(27, 0, 10)), topicId: 'cells' });
    home.note('lysosomes', { ...due(at(29)), ...cloze, topicId: 'cells' });
    home.note('cytoskeleton', { ...due(at(29 + 7)), topicId: 'cells' });
    home.note('archived', { ...due(at(20)), ...flashcard, topicId: 'cells', isArchived: true });
    home.note('deleted', { ...due(at(20)), ...flashcard, topicId: 'cells' });
    deleteDocument(home.db, home.userId, 'deleted');
    home.note('ser-y-estar', { ...due(at(20)), ...flashcard, topicId: 'verbs' });

    expect(await openDeck('cells')).toHaveTextContent('Cell Biology');

    expect(within(main()).getByText('Biology')).toBeInTheDocument();
    await waitFor(() => expect(counts()).toEqual({ Notes: '5', Cards: '4', 'Due today': '2', 'Due this week': '4' }));
  });

  it('counts the notes due today as the sidebar and Revise do', async () => {
    const user = userEvent.setup();
    home.note('overdue', { ...due(at(20)), topicId: 'cells' });
    home.note('tonight', { ...due(at(26, 23, 59)), topicId: 'cells' });
    home.note('after-midnight', { ...due(at(27, 0, 10)), topicId: 'cells' });
    home.note('archived', { ...due(at(20)), topicId: 'cells', isArchived: true });
    home.note('elsewhere', { ...due(at(20)), topicId: 'verbs' });

    await openDeck('cells');

    await waitFor(() => expect(within(sidebar()).getByRole('link', { name: /^Cell Biology/ })).toHaveTextContent('Cell Biology 2 due'));
    expect(counts()['Due today']).toBe('2');
    expect(within(filters()).getByRole('tab', { name: /^Due/ })).toHaveTextContent('Due 2');
    await user.click(within(filters()).getByRole('tab', { name: /^Due/ }));
    expect(rows()).toHaveLength(2);

    await user.click(screen.getByRole('link', { name: 'Revise · 2 due' }));

    expect(currentPath()).toBe('/revision?deck=cells');
    await screen.findByRole('dialog', { name: 'Start revision' });
    expect(screen.getByRole('checkbox', { name: 'Cell Biology' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Spanish verbs' })).not.toBeChecked();
    expect(within(screen.getByRole('checkbox', { name: 'Cell Biology' }).closest('label')!).getByText('2 due')).toBeInTheDocument();
  });

  it('lists its notes soonest review first, with their cards, tags, next review and last edit', async () => {
    noteEditedAt(at(26, 21, 30), 'mitochondria', {
      ...due(at(20)),
      ...flashcard,
      ...cloze,
      title: 'Mitochondria',
      content: '**Two** membranes; the inner one folds into [[cristae-id|cristae]].\n\nMore below.',
      tags: ['organelles', 'energy'],
      topicId: 'cells',
    });
    noteEditedAt(at(25, 14), 'ribosomes', { ...due(at(27, 8)), ...cloze, title: 'Ribosomes', tags: ['organelles'], topicId: 'cells' });
    noteEditedAt(at(23), 'golgi', { ...due(at(31)), title: 'Golgi apparatus', topicId: 'cells' });
    noteEditedAt(at(12), 'cytoskeleton', { ...due(at(28)), ...flashcard, title: 'Cytoskeleton', topicId: 'cells' });

    await openDeck('cells');

    await waitFor(() => expect(rows()).toHaveLength(4));
    expect(within(notesTable()).getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
      'Note',
      'Cards',
      'Tags',
      'Next review',
      'Edited',
    ]);
    expect(rows()).toEqual([
      ['MitochondriaTwo membranes; the inner one folds into cristae.', 'Flashcard · Cloze', '#organelles #energy', 'Due today', '2 h ago'],
      ['Ribosomes', 'Cloze', '#organelles', 'Tomorrow', 'Yesterday'],
      ['Cytoskeleton', 'Flashcard', '—', 'In 2 days', '2 weeks ago'],
      ['Golgi apparatus', 'No cards', '—', 'In 5 days', '3 days ago'],
    ]);
  });

  it('keeps when a note was edited as it is rated', async () => {
    noteEditedAt(at(5), 'golgi', { ...due(at(26)), title: 'Golgi apparatus', topicId: 'cells' });
    saveRating(home.db, home.userId, 'golgi', 'Easy', { kind: 'recall' }, schedulingSettings(), now);

    await openDeck('cells');

    expect(rows().map((row) => row.at(-1))).toEqual(['3 weeks ago']);
  });

  it('opens a note from its row', async () => {
    const user = userEvent.setup();
    home.note('ribosomes', { title: 'Ribosomes', topicId: 'cells' });
    await openDeck('cells');

    await user.click(await within(notesTable()).findByRole('link', { name: 'Ribosomes' }));

    expect(currentPath()).toBe('/notes/ribosomes');
  });

  it('filters its notes by those due, those with cards and those without', async () => {
    const user = userEvent.setup();
    home.note('due-card', { ...due(at(20)), ...flashcard, title: 'Due with a card', topicId: 'cells' });
    home.note('due-bare', { ...due(at(26, 12)), title: 'Due without', topicId: 'cells' });
    home.note('later-card', { ...due(at(30)), ...cloze, title: 'Later with a card', topicId: 'cells' });
    await openDeck('cells');
    await waitFor(() => expect(rows()).toHaveLength(3));

    expect(within(filters()).getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'All 3',
      'Due 2',
      'Has cards 2',
      'No cards 1',
    ]);
    await user.click(within(filters()).getByRole('tab', { name: /^Due/ }));
    expect(shownNotes()).toEqual(['Due with a card', 'Due without']);
    await user.click(within(filters()).getByRole('tab', { name: /^Has cards/ }));
    expect(shownNotes()).toEqual(['Due with a card', 'Later with a card']);
    await user.click(within(filters()).getByRole('tab', { name: /^No cards/ }));
    expect(shownNotes()).toEqual(['Due without']);
  });

  it('searches its notes by title and text', async () => {
    const user = userEvent.setup();
    home.note('a', { title: 'Mitochondria', content: 'Powerhouse', topicId: 'cells' });
    home.note('b', { title: 'Ribosomes', content: 'Make proteins, as the mitochondrion’s do too', topicId: 'cells' });
    home.note('c', { title: 'Golgi', content: 'Sorts proteins', topicId: 'cells' });
    home.note('d', { title: 'Mitosis elsewhere', topicId: 'verbs' });
    await openDeck('cells');
    await waitFor(() => expect(rows()).toHaveLength(3));

    await user.type(screen.getByRole('searchbox', { name: 'Search this deck' }), 'MITO');

    await waitFor(() => expect(shownNotes()).toEqual(['Mitochondria', 'Ribosomes']));
    expect(screen.getByText('Showing 2 of 3 notes')).toBeInTheDocument();
  });

  it('names the text searched for when no note in the deck holds it, whichever filter is chosen', async () => {
    const user = userEvent.setup();
    home.note('a', { title: 'Mitochondria', content: 'Powerhouse', topicId: 'cells' });
    home.note('b', { title: 'Osmosis elsewhere', topicId: 'verbs' });
    await openDeck('cells');
    await waitFor(() => expect(shownNotes()).toEqual(['Mitochondria']));

    await user.type(screen.getByRole('searchbox', { name: 'Search this deck' }), ' Osmosis ');

    expect(await screen.findByRole('cell', { name: 'Nothing matches “Osmosis”' })).toBeInTheDocument();
    expect(notesTable()).toHaveAttribute('aria-rowcount', String(within(notesTable()).getAllByRole('row').length));
    await user.click(within(filters()).getByRole('tab', { name: /^No cards/ }));
    expect(screen.getByRole('cell', { name: 'Nothing matches “Osmosis”' })).toBeInTheDocument();
  });

  it.each([
    ['Due', 'No notes are due today.', { flashcard: { front: 'a', back: 'b' }, reviewData: { nextReviewDate: '2999-01-01T00:00:00.000Z' } }],
    ['Has cards', 'No notes have a card yet.', {}],
    ['No cards', 'Every note has a card.', { flashcard: { front: 'a', back: 'b' } }],
  ])('says why %s is empty: %s', async (tab, says, fields) => {
    const user = userEvent.setup();
    home.note('a', { title: 'Mitochondria', topicId: 'cells', ...fields });
    await openDeck('cells');
    await waitFor(() => expect(shownNotes()).toEqual(['Mitochondria']));

    await user.click(within(filters()).getByRole('tab', { name: new RegExp(`^${tab}`) }));

    expect(await screen.findByRole('cell', { name: says })).toBeInTheDocument();
  });

  it('keeps its notes listed until the first search is answered', async () => {
    const user = userEvent.setup();
    home.note('a', { title: 'Mitochondria', topicId: 'cells' });
    await openDeck('cells');
    await waitFor(() => expect(shownNotes()).toEqual(['Mitochondria']));
    const release = home.holdReads('deckSearch');

    await user.type(screen.getByRole('searchbox', { name: 'Search this deck' }), 'zzz');

    expect(shownNotes()).toEqual(['Mitochondria']);
    release();
    expect(await screen.findByRole('cell', { name: 'Nothing matches “zzz”' })).toBeInTheDocument();
  });

  it('searches for every word typed, in any order', async () => {
    const user = userEvent.setup();
    home.note('a', { title: 'Mitochondria', content: 'Powerhouse', topicId: 'cells' });
    home.note('b', { title: 'Ribosomes', content: 'Make proteins', topicId: 'cells' });
    await openDeck('cells');
    await waitFor(() => expect(rows()).toHaveLength(2));

    await user.type(screen.getByRole('searchbox', { name: 'Search this deck' }), 'proteins ribosomes');

    await waitFor(() => expect(shownNotes()).toEqual(['Ribosomes']));
  });

  it('says when a search could not run, and shows no notes for it', async () => {
    const user = userEvent.setup();
    home.note('a', { title: 'Mitochondria', topicId: 'cells' });
    home.note('b', { title: 'Ribosomes', topicId: 'cells' });
    await openDeck('cells');
    await waitFor(() => expect(rows()).toHaveLength(2));
    const search = screen.getByRole('searchbox', { name: 'Search this deck' });
    await user.type(search, 'ribo');
    await waitFor(() => expect(shownNotes()).toEqual(['Ribosomes']));

    home.refuseReads('disk I/O error');
    await user.clear(search);
    await user.type(search, 'mito');

    expect(await screen.findByRole('alert')).toHaveTextContent('This search couldn’t run. disk I/O error');
    expect(rows()).toEqual([]);
  });

  it('shows the start of a note as plain text, even when its first line runs long', async () => {
    const link = `[Docs](https://example.com/${'a'.repeat(300)})`;
    home.note('long', { title: 'Long', content: `${link} explain **the whole ${'very '.repeat(40)}cell**.\n\nMore.`, topicId: 'cells' });
    home.note('fenced', { title: 'Fenced', content: '```\nconst cell = 1;\n```', topicId: 'cells' });
    home.note('quoted', { title: 'Quoted', content: '> \n\nActual text', topicId: 'cells' });
    home.note('listed', { title: 'Listed', content: '- [ ] \n- Listed text', topicId: 'cells' });
    await openDeck('cells');
    await waitFor(() => expect(rows()).toHaveLength(4));

    const snippet = (title: string) => rows().find((cells) => cells[0]!.startsWith(title))![0]!.slice(title.length);
    expect(snippet('Long')).toMatch(/^Docs explain the whole very very/);
    expect(snippet('Long')).not.toMatch(/[[\]()*]/);
    expect(snippet('Fenced')).toBe('const cell = 1;');
    expect(snippet('Quoted')).toBe('Actual text');
    expect(snippet('Listed')).toBe('Listed text');
  });

  it('shows the start of a note without the marks around one letter, words on two lines or a link by reference', async () => {
    home.note('ir', { title: 'Verbs', content: 'a form of *ir* plus *a* plus an infinitive. *Voy a estudiar esta noche*', topicId: 'cells' });
    home.note('two', { title: 'Wrapped', content: '**Two lines\nof one paragraph**\n\nMore.', topicId: 'cells' });
    home.note('cited', { title: 'Cited', content: '[The source][1] says so.\n\nMore.\n\n[1]: https://example.org', topicId: 'cells' });
    await openDeck('cells');
    await waitFor(() => expect(rows()).toHaveLength(3));

    const snippet = (title: string) => rows().find((cells) => cells[0]!.startsWith(title))![0]!.slice(title.length);
    expect(snippet('Cited')).toBe('The source says so.');
    expect(snippet('Verbs')).toBe('a form of ir plus a plus an infinitive. Voy a estudiar esta noche');
    expect(snippet('Wrapped')).toBe('Two lines of one paragraph');
  });

  it('shows a note that starts with a table or a formula as their text', async () => {
    home.note('wars', { title: 'Wars', content: '| War | Note |\n| --- | --- |\n| First | [[n2\\|Rome]] |\n\nMore.', topicId: 'cells' });
    home.note('mass', { title: 'Mass', content: '$$\nE = mc^2\n$$\n\nMore.', topicId: 'cells' });
    await openDeck('cells');
    await waitFor(() => expect(rows()).toHaveLength(2));

    const snippet = (title: string) => rows().find((cells) => cells[0]!.startsWith(title))![0]!.slice(title.length);
    expect(snippet('Wars')).toBe('War Note');
    expect(snippet('Mass')).toBe('E = mc^2');
  });

  it('shows a first line cut short as plain text wherever the cut falls, with its code as written', async () => {
    const lines = {
      'In the closing mark': `**${'a'.repeat(397)}** and more`,
      'Starred': `*${'word '.repeat(100)}end*`,
      'Underscored': `_${'word '.repeat(100)}end_`,
      'Struck': `~~${'word '.repeat(100)}end~~`,
    };
    home.note('code', { title: 'Code', content: `Use \`*args\` and ${'word '.repeat(100)}`, topicId: 'cells' });
    for (const [title, content] of Object.entries(lines)) home.note(title, { title, content, topicId: 'cells' });
    await openDeck('cells');
    await waitFor(() => expect(rows()).toHaveLength(5));

    const snippet = (title: string) => rows().find((cells) => cells[0]!.startsWith(title))![0]!.slice(title.length);
    for (const title of Object.keys(lines)) {
      expect(snippet(title), title).toMatch(/^(a|word)/);
      expect(snippet(title), title).not.toMatch(/[*_~]/);
    }
    expect(snippet('Code')).toMatch(/^Use \*args and word word/);
  });

  it('draws only the rows near the window in a long deck, and counts them all', async () => {
    for (let i = 0; i < 250; i += 1) home.note(`note-${i}`, { title: `Note ${i}`, topicId: 'cells' });
    await openDeck('cells');

    expect(await screen.findByText('250 notes')).toBeInTheDocument();
    expect(notesTable()).toHaveAttribute('aria-rowcount', '251');
    expect(rows().length).toBeGreaterThan(0);
    expect(rows().length).toBeLessThan(250);
  });

  it('shows an edit from another tab', async () => {
    home.note('ribosomes', { title: 'Ribosomes', topicId: 'cells' });
    await openDeck('cells');
    await within(notesTable()).findByRole('link', { name: 'Ribosomes' });

    await act(() => home.storage.write('editNote', home.userId, 'ribosomes', { title: 'Free ribosomes', content: '', topicId: 'cells' }));

    expect(await within(notesTable()).findByRole('link', { name: 'Free ribosomes' })).toBeInTheDocument();
  });

  it('says when it has no notes yet', async () => {
    await openDeck('cells');

    expect(await screen.findByText('No notes in this deck yet.')).toBeInTheDocument();
  });

  it('offers its options', async () => {
    await openDeck('cells');

    expect(screen.getByRole('button', { name: 'Deck options' })).toBeInTheDocument();
  });

  it('saves a note started with its Note button in the deck', async () => {
    const user = userEvent.setup();
    await openDeck('cells');

    await user.click(within(main()).getByRole('link', { name: 'Note' }));
    await user.type(await screen.findByRole('textbox', { name: 'Title' }), 'Ribosomes');

    await waitFor(() => expect(currentPath()).toMatch(/^\/notes\/(?!new)/));
    const id = currentPath().replace('/notes/', '');
    await waitFor(() => expect(getDocument(home.db, home.userId, id)?.topicId).toBe('cells'));
  });

  it('shows its deck on a note started with its Note button', async () => {
    const user = userEvent.setup();
    await openDeck('cells');

    await user.click(within(main()).getByRole('link', { name: 'Note' }));

    expect(await screen.findByRole('button', { name: 'Deck: Cell Biology' })).toBeInTheDocument();
  });

  it('saves a note started with New note in the sidebar in no deck', async () => {
    const user = userEvent.setup();
    await openDeck('cells');

    await user.click(within(sidebar()).getByRole('link', { name: /^New note/ }));
    await user.type(await screen.findByRole('textbox', { name: 'Title' }), 'Ribosomes');

    await waitFor(() => expect(currentPath()).toMatch(/^\/notes\/(?!new)/));
    const id = currentPath().replace('/notes/', '');
    await waitFor(() => expect(getDocument(home.db, home.userId, id)).toBeDefined());
    expect(getDocument(home.db, home.userId, id)?.topicId ?? null).toBeNull();
  });
});

describe('a deck that is not open to revise', () => {
  it('says an archived deck is archived, offers no Revise, and still lists its notes', async () => {
    home.deck('old', 'Old deck', { isArchived: true });
    home.note('kept', { ...due(at(20)), title: 'Kept note', topicId: 'old' });

    expect(await openDeck('old')).toHaveTextContent('Old deck');

    expect(screen.getByText(/This deck is archived/)).toBeInTheDocument();
    expect(within(main()).queryByRole('link', { name: /^Revise/ })).not.toBeInTheDocument();
    expect(await within(notesTable()).findByRole('link', { name: 'Kept note' })).toBeInTheDocument();
    expect(counts()['Due today']).toBe('0');
  });

  it('saves a note started with its Note button in the archived deck, and says the deck is archived', async () => {
    const user = userEvent.setup();
    home.deck('old', 'Old deck', { isArchived: true });
    await openDeck('old');

    await user.click(within(main()).getByRole('link', { name: 'Note' }));
    expect(await screen.findByRole('button', { name: 'Deck: Old deck (archived)' })).toBeInTheDocument();
    await user.type(await screen.findByRole('textbox', { name: 'Title' }), 'Kept note');

    await waitFor(() => expect(currentPath()).toMatch(/^\/notes\/(?!new)/));
    const id = currentPath().replace('/notes/', '');
    await waitFor(() => expect(getDocument(home.db, home.userId, id)?.topicId).toBe('old'));
    expect(await screen.findByRole('button', { name: 'Deck: Old deck (archived)' })).toBeEnabled();
  });

  it('says a deleted deck was deleted', async () => {
    home.deck('gone', 'Gone deck');
    deleteDocument(home.db, home.userId, 'gone');

    expect(await openDeck('gone')).toHaveTextContent('This deck was deleted');

    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Home' })).toHaveAttribute('href', '/');
  });

  it('says a deck it does not hold is not in this browser', async () => {
    home.note('not-a-deck', { title: 'A note' });

    expect(await openDeck('never-synced')).toHaveTextContent('This deck isn’t here');
    closeApps();
    expect(await openDeck('not-a-deck')).toHaveTextContent('This deck isn’t here');

    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('says when it could not read the deck', async () => {
    home.deck('cells', 'Cell Biology');
    home.refuseReads('disk I/O error');
    openApp('/decks/cells', home.firebase, home.storage);

    expect(await screen.findByRole('alert')).toHaveTextContent('This deck couldn’t be read. disk I/O error');
  });
});
