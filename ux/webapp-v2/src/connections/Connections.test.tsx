import type { ConnectionFields } from '@memorylab/core';
import { deleteDocument, removeConnection, saveConnection } from '@memorylab/storage';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';

import { deckApp } from '../decks/test/deckApp';

let app: ReturnType<typeof deckApp>;

beforeEach(() => {
  app = deckApp();
});

const connect = (fromNoteId: string, toNoteId: string, fields: Partial<ConnectionFields> = {}) =>
  saveConnection(app.db, app.userId, { fromNoteId, toNoteId, ...fields }).id;

const graphList = () => screen.getByRole('list', { name: 'Notes in the graph' });

/** Each note the graph shows, as its button's name and the links listed beside it. */
const listed = () =>
  within(graphList())
    .queryAllByRole('listitem')
    .map((item) => [within(item).getByRole('button').textContent, item.querySelector('[data-links]')?.textContent]);

async function openConnections(path = '/connections') {
  const view = app.open(path);
  await screen.findByRole('heading', { level: 1, name: 'Connections' });
  await waitFor(() => expect(graphList()).toBeInTheDocument());
  return view;
}

async function choose(name: string) {
  const user = userEvent.setup();
  await user.click(screen.getByRole('combobox', { name: 'Topic or deck' }));
  await user.click(await screen.findByRole('option', { name }));
  await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
}

describe('Connections', () => {
  it('shows every note with the notes it is connected to, and no page', async () => {
    const krebs = app.note({ title: 'Krebs cycle' });
    const mitochondria = app.note({ title: 'Mitochondria' });
    app.note({ title: 'Ser vs estar' });
    app.deck('Week 3', { contentType: 'page', content: null, parentId: null });
    connect(mitochondria, krebs);

    await openConnections();

    await waitFor(() =>
      expect(listed()).toEqual(
        expect.arrayContaining([
          ['Krebs cycle', 'Linked to Mitochondria'],
          ['Mitochondria', 'Linked to Krebs cycle'],
          ['Ser vs estar', 'No links'],
        ]),
      ),
    );
    expect(listed()).toHaveLength(3);
  });

  it('draws connections, not the links in notes’ text, and none waiting in To check, outdated or removed', async () => {
    const krebs = app.note({ title: 'Krebs cycle' });
    const golgi = app.note({ title: 'Golgi apparatus' });
    const ribosomes = app.note({ title: 'Ribosomes' });
    const cristae = app.note({ title: 'Cristae' });
    const mitochondria = app.note({ title: 'Mitochondria', content: `Where the [[${krebs}|Krebs cycle]] runs.` });
    connect(mitochondria, golgi, { state: 'toCheck' });
    connect(mitochondria, ribosomes, { state: 'outdated' });
    connect(mitochondria, cristae);
    removeConnection(app.db, app.userId, connect(mitochondria, cristae));

    await openConnections();

    await waitFor(() => expect(listed()).toHaveLength(5));
    expect(listed().every(([, links]) => links === 'No links')).toBe(true);
  });

  it('shows a note not written yet once, linked to every note that names it', async () => {
    app.note({ title: 'Mitochondria', content: 'See [[Krebs cycle]].' });
    app.note({ title: 'Cellular respiration', content: 'Then the [[Krebs cycle]].' });

    await openConnections();

    await waitFor(() =>
      expect(listed()).toContainEqual(['Krebs cycle (not written yet)', 'Linked to Cellular respiration, Mitochondria']),
    );
    expect(listed()).toHaveLength(3);
  });

  it('leaves out a connection to an archived or deleted note', async () => {
    const archived = app.note({ title: 'Golgi apparatus', isArchived: true });
    const deleted = app.note({ title: 'Ribosomes' });
    const mitochondria = app.note({ title: 'Mitochondria' });
    connect(mitochondria, archived);
    connect(mitochondria, deleted);
    deleteDocument(app.db, app.userId, deleted);

    await openConnections();

    await waitFor(() => expect(listed()).toEqual([['Mitochondria', 'No links']]));
  });

  it('shows the type and reason of a connection that is selected', async () => {
    const krebs = app.note({ title: 'Krebs cycle' });
    const respiration = app.note({ title: 'Cellular respiration' });
    connect(krebs, respiration, { relation: 'partOf', reason: 'The Krebs cycle is the second stage of cellular respiration.' });
    await openConnections();
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'Krebs cycle is part of Cellular respiration' }));

    const details = await screen.findByRole('region', { name: 'Connection' });
    expect(details).toHaveTextContent('Krebs cycle → Cellular respiration');
    expect(details).toHaveTextContent('Part of');
    expect(details).toHaveTextContent('The Krebs cycle is the second stage of cellular respiration.');
    await user.click(within(details).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('region', { name: 'Connection' })).not.toBeInTheDocument();
  });

  it('takes the keyboard to a connection chosen from the list, and back to it when closed', async () => {
    const krebs = app.note({ title: 'Krebs cycle' });
    const respiration = app.note({ title: 'Cellular respiration' });
    connect(krebs, respiration, { relation: 'partOf', reason: 'The Krebs cycle is the second stage of cellular respiration.' });
    await openConnections();
    const user = userEvent.setup();
    const line = await screen.findByRole('button', { name: 'Krebs cycle is part of Cellular respiration' });

    line.focus();
    await user.keyboard('{Enter}');

    await waitFor(() => expect(screen.getByRole('region', { name: 'Connection' })).toHaveFocus());
    await user.click(within(screen.getByRole('region', { name: 'Connection' })).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(line).toHaveFocus());
  });

  it('takes the keyboard to a connection’s details when it is chosen again while they are open', async () => {
    connect(app.note({ title: 'Krebs cycle' }), app.note({ title: 'Cellular respiration' }));
    await openConnections();
    const user = userEvent.setup();
    const line = await screen.findByRole('button', { name: 'Krebs cycle is connected to Cellular respiration' });
    line.focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByRole('region', { name: 'Connection' })).toHaveFocus());

    line.focus();
    await user.keyboard('{Enter}');

    await waitFor(() => expect(screen.getByRole('region', { name: 'Connection' })).toHaveFocus());
  });

  it('says a connection a person made has no type or reason yet', async () => {
    const krebs = app.note({ title: 'Krebs cycle' });
    const respiration = app.note({ title: 'Cellular respiration' });
    connect(krebs, respiration);
    await openConnections();

    await userEvent.setup().click(await screen.findByRole('button', { name: 'Krebs cycle is connected to Cellular respiration' }));

    const details = await screen.findByRole('region', { name: 'Connection' });
    expect(details).toHaveTextContent('No type yet');
    expect(details).toHaveTextContent('No reason yet');
  });

  it('shows one deck’s notes, without their links to notes outside it', async () => {
    const biology = app.topic('Biology');
    const cells = app.deck('Cell Biology', { topicId: biology });
    const genetics = app.deck('Genetics', { topicId: biology });
    const inheritance = app.note({ title: 'Mitochondrial inheritance', topicId: genetics });
    const krebs = app.note({ title: 'Krebs cycle', topicId: cells });
    const mitochondria = app.note({ title: 'Mitochondria', topicId: cells });
    connect(mitochondria, krebs);
    connect(mitochondria, inheritance);

    await openConnections();
    await choose('Biology › Cell Biology');

    await waitFor(() =>
      expect(listed()).toEqual(
        expect.arrayContaining([
          ['Krebs cycle', 'Linked to Mitochondria'],
          ['Mitochondria', 'Linked to Krebs cycle'],
        ]),
      ),
    );
    expect(listed()).toHaveLength(2);
  });

  it('shows a topic’s notes from every deck in it', async () => {
    const biology = app.topic('Biology');
    const cells = app.deck('Cell Biology', { topicId: biology });
    const genetics = app.deck('Genetics', { topicId: biology });
    const spanish = app.deck('Spanish verbs');
    const inheritance = app.note({ title: 'Mitochondrial inheritance', topicId: genetics });
    connect(app.note({ title: 'Mitochondria', topicId: cells }), inheritance);
    app.note({ title: 'Ser vs estar', topicId: spanish });

    await openConnections();
    await choose('Biology · All decks');

    await waitFor(() =>
      expect(listed()).toEqual(
        expect.arrayContaining([
          ['Mitochondrial inheritance', 'Linked to Mitochondria'],
          ['Mitochondria', 'Linked to Mitochondrial inheritance'],
        ]),
      ),
    );
    expect(listed()).toHaveLength(2);
  });

  it('hides the notes with no links when orphans are turned off', async () => {
    connect(app.note({ title: 'Mitochondria' }), app.note({ title: 'Krebs cycle' }));
    app.note({ title: 'Ser vs estar' });
    await openConnections();
    await waitFor(() => expect(listed()).toHaveLength(3));

    await userEvent.setup().click(screen.getByRole('switch', { name: 'Show orphans' }));

    await waitFor(() => expect(listed().map(([title]) => title)).toEqual(expect.arrayContaining(['Krebs cycle', 'Mitochondria'])));
    expect(listed()).toHaveLength(2);
  });

  it('finds notes by title, with the notes they link to', async () => {
    connect(app.note({ title: 'Mitochondria' }), app.note({ title: 'Krebs cycle' }));
    app.note({ title: 'Ser vs estar' });
    await openConnections();
    await waitFor(() => expect(listed()).toHaveLength(3));

    await userEvent.setup().type(screen.getByRole('searchbox', { name: 'Find a note' }), 'krebs');

    await waitFor(() => expect(listed().map(([title]) => title)).toEqual(expect.arrayContaining(['Krebs cycle', 'Mitochondria'])));
    expect(listed()).toHaveLength(2);
  });

  it('says what it will show, and how, on an account with no notes', async () => {
    await openConnections();

    expect(
      await screen.findByText('Your notes and their connections show here. Write a note, and AI links it to related ones.'),
    ).toBeInTheDocument();
  });

  it('says there is nothing to show when every note is an orphan, and orphans are off', async () => {
    app.note({ title: 'Krebs cycle' });
    await openConnections();
    await waitFor(() => expect(listed()).toHaveLength(1));

    await userEvent.setup().click(screen.getByRole('switch', { name: 'Show orphans' }));

    expect(await screen.findByText('No connections to display')).toBeInTheDocument();
  });

  it('names the text typed in Find a note when no note has it in its title', async () => {
    app.note({ title: 'Krebs cycle' });
    await openConnections();
    await waitFor(() => expect(listed()).toHaveLength(1));

    await userEvent.setup().type(screen.getByRole('searchbox', { name: 'Find a note' }), ' osmosis ');

    expect(await screen.findByText('Nothing matches “osmosis”')).toBeInTheDocument();
  });

  it('opens a note when it is selected', async () => {
    const krebs = app.note({ title: 'Krebs cycle' });
    const view = await openConnections();

    await userEvent.setup().click(await within(graphList()).findByRole('button', { name: 'Krebs cycle' }));

    await waitFor(() => expect(view.path()).toBe(`/notes/${krebs}`));
  });

  it('writes a note not written yet when it is selected, and links the notes that named it to it', async () => {
    const mitochondria = app.note({ title: 'Mitochondria', content: 'See [[Krebs cycle]], twice: [[Krebs cycle]].' });
    const respiration = app.note({ title: 'Cellular respiration', content: 'Then the [[Krebs cycle]].', isArchived: true });
    const view = await openConnections();
    const user = userEvent.setup();

    await user.click(await within(graphList()).findByRole('button', { name: 'Krebs cycle (not written yet)' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Write Krebs cycle?' });
    await user.click(within(dialog).getByRole('button', { name: 'Write it' }));

    await waitFor(() => expect(view.path()).toMatch(/^\/notes\/(?!new)/));
    const written = view.path().slice('/notes/'.length);
    expect(app.stored(written)).toMatchObject({ contentType: 'note', title: 'Krebs cycle', content: '' });
    expect(app.stored(mitochondria)?.content).toBe(`See [[${written}|Krebs cycle]], twice: [[${written}|Krebs cycle]].`);
    expect(app.stored(respiration)?.content).toBe(`Then the [[${written}|Krebs cycle]].`);
  });

  it('links a note not written yet by its title as typed, dollar signs and all', async () => {
    const budget = app.note({ title: 'Budget', content: 'See [[Cost $& benefit]] and [[Cost $& benefit]].' });
    const view = await openConnections();
    const user = userEvent.setup();

    await user.click(await within(graphList()).findByRole('button', { name: 'Cost $& benefit (not written yet)' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Write it' }));

    await waitFor(() => expect(view.path()).toMatch(/^\/notes\/(?!new)/));
    const written = view.path().slice('/notes/'.length);
    expect(app.stored(budget)?.content).toBe(`See [[${written}|Cost $& benefit]] and [[${written}|Cost $& benefit]].`);
  });

  it('writes nothing when writing a note not written yet is cancelled', async () => {
    const mitochondria = app.note({ title: 'Mitochondria', content: 'See [[Krebs cycle]].' });
    const view = await openConnections();
    const user = userEvent.setup();

    await user.click(await within(graphList()).findByRole('button', { name: 'Krebs cycle (not written yet)' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Write Krebs cycle?' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(view.path()).toBe('/connections');
    expect(app.all('note')).toHaveLength(1);
    expect(app.stored(mitochondria)?.content).toBe('See [[Krebs cycle]].');
  });
});
